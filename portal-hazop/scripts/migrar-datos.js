// Migra UNA VEZ los datos locales de data/ (versión anterior del portal) a Supabase:
//   data/users.json                → admin_users (conserva el hash; no se piden contraseñas)
//   data/catalog.json              → units + hazop_revisions (publicada, borrador e historial)
//   data/units/<id>.<tipo>.json    → hazop_nodes / hazop_causes / hazop_consequences / hazop_safeguards
//   data/pdf/*.pdf                 → Storage hazop-pdfs/hazop/<unidad>/
//   data/sif/<unidad>/             → sif_documents + Storage hazop-pdfs/sif/<unidad>/
//   data/audit.log                 → audit_log
// Uso:  npm run migrar-datos            (se niega a correr de nuevo si ya se migró)
//       npm run migrar-datos -- --force (vuelve a intentarlo; omite unidades y usuarios que ya existen)
import { requireEnv } from '../lib/env.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, query, tx, ensureSchema } from '../lib/db.js';
import { ensureBucket, putPdf } from '../lib/storage.js';
import { insertRevision, loadRevisionData } from '../lib/hazop-store.js';
import { insertSifDoc, sifPdfKey } from '../lib/sif-store.js';

requireEnv('DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const force = process.argv.includes('--force');
const readJSON = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const safeId = s => String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

if (!fs.existsSync(path.join(DATA, 'catalog.json'))) { console.error(`No hay datos que migrar en ${DATA}`); process.exit(1); }
try {
  await ensureSchema();
  await ensureBucket();
} catch (e) {
  console.error('✘ No se pudo conectar con Supabase:', e.message);
  console.error('  Revise DATABASE_URL (Supabase → Connect → Session pooler), SUPABASE_URL y SUPABASE_SERVICE_KEY (clave service_role).');
  process.exit(1);
}
const { rowCount: done } = await query(`select 1 from audit_log where action = 'MIGRACION_DATOS' limit 1`);
if (done && !force) {
  console.error('Los datos de data/ ya se migraron antes. Para reintentar (omitiendo lo que ya existe) use:  npm run migrar-datos -- --force');
  process.exit(1);
}

// ---------- administradores ----------
for (const u of readJSON(path.join(DATA, 'users.json'), [])) {
  const { rowCount } = await query('insert into admin_users (username, name, password_hash, created_at) values ($1, $2, $3, coalesce($4::timestamptz, now())) on conflict (username) do nothing',
    [u.user, u.name || u.user, u.hash, u.created || null]);
  console.log(rowCount ? `✔ Administrador ${u.user}` : `· Administrador ${u.user} ya existía`);
}

// ---------- unidades, revisiones HAZOP y documentos SIF ----------
async function uploadHazopPdf(unit, file) {
  if (!file) return null;
  const f = path.join(DATA, 'pdf', path.basename(file));
  if (!fs.existsSync(f)) { console.log(`  ⚠ falta el PDF ${file}`); return null; }
  const key = `hazop/${unit}/${path.basename(file)}`;
  await putPdf(key, fs.readFileSync(f));
  return key;
}
const revFields = (r, pdfPath) => ({ pdfPath, original: r.original, revision: r.revision, docTitle: r.docTitle, by: r.by, stats: r.stats, warnings: r.warnings });

let ok = true;
for (const u of readJSON(path.join(DATA, 'catalog.json'), [])) {
  const { rowCount: exists } = await query('select 1 from units where id = $1', [u.id]);
  if (exists) { console.log(`· Unidad ${u.code} ya existe en la base, se omite`); continue; }
  console.log(`Unidad ${u.code}:`);
  // Primero los PDF (Storage), luego todo lo de la unidad en una sola transacción
  const pubData = u.published && readJSON(path.join(DATA, 'units', `${u.id}.published.json`), null);
  const draftData = u.draft && readJSON(path.join(DATA, 'units', `${u.id}.draft.json`), null);
  if (u.published && !pubData) console.log('  ⚠ falta el JSON de la revisión publicada: se omite');
  if (u.draft && !draftData) console.log('  ⚠ falta el JSON del borrador: se omite');
  const pubPdf = pubData && await uploadHazopPdf(u.id, u.published.file);
  const draftPdf = draftData && await uploadHazopPdf(u.id, u.draft.file);
  const history = [];
  for (const h of u.history || []) history.push({ h, pdf: await uploadHazopPdf(u.id, h.file) });
  const sifDocs = [];
  for (const d of readJSON(path.join(DATA, 'sif', safeId(u.id), 'index.json'), { docs: [] }).docs) {
    const f = path.join(DATA, 'sif', safeId(u.id), `${safeId(d.id)}.pdf`);
    let key = null;
    if (fs.existsSync(f)) { key = sifPdfKey(u.id, d.id); await putPdf(key, fs.readFileSync(f)); } else console.log(`  ⚠ falta el PDF del documento SIF ${d.number || d.title}`);
    sifDocs.push({ d, key });
  }
  const ids = await tx(async c => {
    await c.query('insert into units (id, code, name, area) values ($1, $2, $3, $4)', [u.id, u.code, u.name, u.area || '']);
    const ids = {};
    if (pubData) ids.published = await insertRevision(c, u.id, 'published', { ...revFields(u.published, pubPdf), uploadedAt: u.published.at, publishedAt: u.published.at, publishedBy: u.published.publishedBy || u.published.by }, pubData);
    if (draftData) ids.draft = await insertRevision(c, u.id, 'draft', { ...revFields(u.draft, draftPdf), uploadedAt: u.draft.at }, draftData);
    for (const { h, pdf } of history) await insertRevision(c, u.id, 'archived', { ...revFields(h, pdf), uploadedAt: h.at, publishedAt: h.at, publishedBy: h.publishedBy, replacedAt: h.replacedAt, unpublished: h.unpublished }, null);
    for (const { d, key } of sifDocs) await insertSifDoc(c, u.id, d, key);
    return ids;
  });
  // Verificación: lo que se lee de la base debe ser idéntico al JSON original
  for (const [kind, data] of [['published', pubData], ['draft', draftData]]) {
    if (!ids[kind]) continue;
    const back = await loadRevisionData(ids[kind]);
    const same = JSON.stringify(sortKeys(back)) === JSON.stringify(sortKeys(data));
    if (!same) ok = false;
    console.log(`  ${same ? '✔' : '✘'} ${kind === 'published' ? 'Publicado' : 'Borrador'}: ${data.stats.nodes} nodos · ${data.stats.causes} causas · ${data.stats.consequences} consecuencias · ${data.stats.safeguards} salvaguardas${same ? '' : '  ← NO COINCIDE con el JSON original'}`);
  }
  if (history.length) console.log(`  ✔ Historial: ${history.length} revisión(es)`);
  if (sifDocs.length) console.log(`  ✔ Documentos SIF: ${sifDocs.length} (${sifDocs.reduce((a, x) => a + (x.d.sifs?.length || 0), 0)} SIF)`);
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]));
  return v;
}

// ---------- bitácora ----------
const { rowCount: hadAudit } = await query('select 1 from audit_log limit 1');
const auditFile = path.join(DATA, 'audit.log');
if (!hadAudit && fs.existsSync(auditFile)) {
  const rows = fs.readFileSync(auditFile, 'utf8').split('\n').filter(Boolean).map(l => { const [at, username, action, detail] = l.split('\t'); return { at, username, action, detail: detail || '' }; });
  await query(`insert into audit_log (at, username, action, detail) select x.at, x.username, x.action, x.detail from jsonb_to_recordset($1::jsonb) as x(at timestamptz, username text, action text, detail text)`, [JSON.stringify(rows)]);
  console.log(`✔ Bitácora: ${rows.length} evento(s)`);
}
await query(`insert into audit_log (username, action, detail) values ('terminal', 'MIGRACION_DATOS', $1)`, [`desde ${DATA}${ok ? '' : ' (con diferencias)'}`]);
await pool.end();
console.log(ok ? '\nMigración terminada. Ya puede borrar o archivar la carpeta data/.' : '\n✘ Migración terminada con diferencias: revise los mensajes de arriba antes de borrar data/.');
process.exitCode = ok ? 0 : 1;
