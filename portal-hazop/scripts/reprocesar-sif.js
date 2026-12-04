// Vuelve a leer los documentos SIF ya cargados (todas las unidades o las indicadas) con el lector actual.
// Útil después de mejorar parser/sif.js: no hace falta volver a subir los PDF.
// Uso:  npm run reprocesar-sif [-- <id-unidad> …]
import { requireEnv } from '../lib/env.js';
import { pool, query, audit } from '../lib/db.js';
import { sifStore as store } from '../lib/sif-store.js';

requireEnv('DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY');
const all = (await query('select id from units order by id')).rows.map(r => r.id);
const units = process.argv.slice(2).length ? process.argv.slice(2) : all;
for (const unit of units) {
  if (!all.includes(unit)) { console.error(`No existe la unidad "${unit}".`); process.exitCode = 1; continue; }
  if (!(await store.list(unit)).length) continue;
  console.log(`Unidad ${unit}:`);
  for (const r of await store.reprocess(unit)) {
    if (r.error) { console.log(`  ✘ ${r.doc.number || r.doc.title}: ${r.error}`); continue; }
    const d = r.doc, kind = { srs: 'SRS', verification: 'Verificación SIL', reference: 'Consulta' }[d.kind];
    console.log(`  ✔ ${d.number || d.title} → ${kind}${d.kind !== 'reference' ? ` · ${d.count} SIF` : ''}${r.was !== d.kind ? ` (antes: ${r.was})` : ''}`);
    d.warnings.forEach(w => console.log('    ⚠ ' + w));
  }
  const v = await store.view(unit);
  console.log(`  → ${v.sifs.filter(s => s.silReq).length} SIF con SIL requerido · ${v.sifs.filter(s => !s.silReq).length} sin SIL`);
  await audit('terminal', 'REPROCESAR_SIF', unit);
}
await pool.end();
