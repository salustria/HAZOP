// Portal HAZOP-SIL · Consulta operativa
// - Consulta pública (sin login) de los HAZOP publicados.
// - Panel de administrador (con login) para cargar los PDF PHAWorks de cada unidad.
// Almacenamiento: Supabase (PostgreSQL vía DATABASE_URL + Storage, bucket privado hazop-pdfs).
import { requireEnv } from './lib/env.js';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, query, ensureSchema, audit } from './lib/db.js';
import { ensureBucket, getPdf, removePdfs } from './lib/storage.js';
import * as hazop from './lib/hazop-store.js';
import { slug, fail, loadDraft, loadPackage } from './lib/hazop-upload.js';
import { sifStore as SIF } from './lib/sif-store.js';

requireEnv('DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'SESSION_SECRET');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

// ---------- caché de lo publicado + índice de búsqueda global ----------
// Los datos publicados cambian solo al publicar/despublicar, así que se guardan en memoria.
const published = new Map();   // unitId → { unit, data }
let searchIndex = [];
// Riesgo crítico de una causa = menor nivel de riesgo entre sus consecuencias (1 = mayor riesgo según la matriz)
const critLevel = s => { const rs = s.cons.map(c => +c.risk).filter(r => r >= 1 && r <= 5); return rs.length ? Math.min(...rs) : 0; };
const highCount = {}; // causas con riesgo crítico 1–2 por unidad (se recalcula desde los datos publicados)
async function rebuildIndex() {
  const all = await hazop.listUnits(), byId = new Map(all.map(u => [u.id, u]));
  const units = all.filter(u => u.published);
  const loaded = await Promise.all(units.map(async u => ({ unit: u, data: await hazop.loadRevisionData(u.published.id) })));
  const idx = [];
  published.clear();
  for (const { unit: u, data: d } of loaded) {
    if (!d) continue;
    published.set(u.id, { unit: u, data: d });
    const top = u.parent ? byId.get(u.parent) : u;   // los resultados de un paquete se muestran en su unidad
    const nodeName = Object.fromEntries(d.nodes.map(n => [n.id, n.name]));
    highCount[u.id] = d.scenarios.filter(s => { const c = critLevel(s); return c && c <= 2; }).length;
    for (const s of d.scenarios) {
      const txt = [s.cause, s.notes, ...s.cons.map(c => c.text), ...s.cons.flatMap(c => c.sg.map(g => g.text)), nodeName[s.node]].join(' ');
      idx.push({ unit: top.id, unitCode: top.code, unitName: top.name, ...(u.parent ? { pkg: u.id, pkgCode: u.code } : {}), node: s.node, nodeName: nodeName[s.node], id: s.id, dev: s.dev, cause: s.cause,
        rs: s.cons.filter(c => +c.risk).map(c => ({ risk: +c.risk, sev: c.sev, lik: c.lik })), crit: critLevel(s), hay: txt.toLowerCase(), hayN: txt.toLowerCase().replace(/[^a-z0-9]/g, '') });
    }
  }
  searchIndex = idx;
}

// Primer administrador: si la tabla admin_users está vacía, se crea con ADMIN_USER / ADMIN_PASSWORD.
// Si ya existe algún administrador no se modifica nada.
async function ensureAdmin() {
  const { rows: [{ n }] } = await query('select count(*)::int as n from admin_users');
  if (n > 0) return;
  const user = String(process.env.ADMIN_USER || '').trim().toLowerCase(), pass = process.env.ADMIN_PASSWORD || '';
  if (!user || !pass) return console.warn('⚠  No hay administradores. Defina ADMIN_USER y ADMIN_PASSWORD y reinicie.');
  if (!/^[a-z0-9._-]{3,30}$/.test(user)) return console.error('⚠  ADMIN_USER inválido (3-30 caracteres: letras, números, . _ -)');
  if (pass.length < 10) return console.error('⚠  ADMIN_PASSWORD debe tener al menos 10 caracteres');
  await query('insert into admin_users (username, name, password_hash) values ($1, $2, $3) on conflict (username) do nothing',
    [user, process.env.ADMIN_NAME || user, await bcrypt.hash(pass, 12)]);
  console.log(`✔ Administrador "${user}" creado desde variables de entorno.`);
}

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
// Render (y otros PaaS) ponen un proxy delante: necesario para cookies "secure" y para la IP real en el límite de intentos
if (process.env.RENDER || process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.use(helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'] } },
}));
app.use(express.json({ limit: '200kb' }));
const PgStore = connectPgSimple(session);
app.use(session({
  name: 'hazop.sid', secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false,
  store: new PgStore({ pool, tableName: 'session', createTableIfMissing: false, pruneSessionInterval: 15 * 60 }),
  cookie: { httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE === '1' || (!!process.env.RENDER && process.env.COOKIE_SECURE !== '0'), maxAge: 8 * 3600 * 1000 },
}));

// Protección CSRF simple: toda petición de admin que modifica datos debe traer este encabezado
const requireAdmin = (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'Sesión no iniciada' });
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'hazop-admin') return res.status(403).json({ error: 'Solicitud rechazada' });
  next();
};

// ---------- API pública (sin login) ----------
// Cada unidad trae su HAZOP principal y, en "packages", los HAZOP de sus paquetes publicados
const pubInfo = u => ({ id: u.id, code: u.code, name: u.name, area: u.area, published: !!u.published,
  revision: u.published?.revision, docTitle: u.published?.docTitle, publishedAt: u.published?.at, hasPdf: !!u.published?.file, stats: u.published && { ...u.published.stats, high: highCount[u.id] ?? u.published.stats?.high } });
app.get('/api/units', async (req, res) => {
  const all = await hazop.listUnits();
  res.json(all.filter(u => !u.parent).map(u => ({ ...pubInfo(u), packages: all.filter(p => p.parent === u.id && p.published).map(pubInfo) })));
});
// ¿La unidad se ve en la consulta? Basta con su HAZOP principal o el de alguno de sus paquetes
const visible = id => published.has(id) || [...published.values()].some(p => p.unit.parent === id);
app.get('/api/units/:id', (req, res) => {
  const p = published.get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Unidad no encontrada o sin HAZOP publicado' });
  const u = p.unit;
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ unit: { id: u.id, parent: u.parent, code: u.code, name: u.name, area: u.area, revision: u.published.revision, docTitle: u.published.docTitle, publishedAt: u.published.at }, ...p.data });
});
// Descarga pública del PDF de la revisión publicada (borradores e historial siguen siendo privados)
app.get('/api/units/:id/pdf', async (req, res) => {
  const u = published.get(req.params.id)?.unit;
  const buf = u?.published?.file && await getPdf(u.published.file);
  if (!buf) return res.status(404).json({ error: 'Documento no disponible' });
  const name = [u.code, u.published.docTitle, u.published.revision].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 150) + '.pdf';
  res.attachment(name).set({ 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' }).send(buf);
});
// SIF de la unidad (unión de SRS + verificaciones SIL cargadas) y sus documentos fuente
app.get('/api/units/:id/sif', async (req, res) => {
  if (!visible(req.params.id)) return res.status(404).json({ error: 'Unidad no encontrada o sin HAZOP publicado' });
  res.set('Cache-Control', 'public, max-age=300');
  res.json(await SIF.view(req.params.id));
});
// Documento SIF en el visor de PDF del navegador (se abre en la página indicada con #page=N)
app.get('/api/units/:id/sif/docs/:doc', async (req, res) => {
  const f = visible(req.params.id) && await SIF.pdf(req.params.id, req.params.doc);
  if (!f) return res.status(404).json({ error: 'Documento no disponible' });
  const name = ([f.doc.number, f.doc.revision].filter(Boolean).join(' ') || f.doc.title || '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 150) || 'documento-sif';
  res.removeHeader('Content-Security-Policy');   // la CSP del portal bloquea el visor de PDF integrado del navegador
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name.replace(/[^\x20-\x7e]/g, '_')}.pdf"; filename*=UTF-8''${encodeURIComponent(name)}.pdf`, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' });
  res.send(f.buf);
});
app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '').toLowerCase().trim().slice(0, 80);
  if (q.length < 2) return res.json({ q, results: [] });
  const words = q.split(/\s+/);
  const out = searchIndex.filter(s => words.every(w => { const wn = w.replace(/[^a-z0-9]/g, ''); return s.hay.includes(w) || (wn.length >= 3 && s.hayN.includes(wn)); }))
    .sort((a, b) => (a.crit || 99) - (b.crit || 99)).slice(0, 300)
    .map(({ hay, hayN, ...r }) => r);
  res.json({ q, results: out });
});

// ---------- autenticación ----------
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiados intentos. Espere 15 minutos.' } });
app.post('/api/login', loginLimiter, async (req, res) => {
  const { user, password } = req.body || {};
  const { rows: [u] } = await query('select username, name, password_hash from admin_users where username = $1', [String(user || '').trim().toLowerCase()]);
  if (!u || !(await bcrypt.compare(String(password || ''), u.password_hash))) { audit(String(user || '?'), 'LOGIN_FALLIDO', req.ip); return res.status(401).json({ error: 'Usuario o contraseña incorrectos' }); }
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: 'Error de sesión' });
    req.session.user = u.username; req.session.name = u.name || u.username;
    audit(u.username, 'LOGIN', req.ip);
    res.json({ user: u.username, name: req.session.name });
  });
});
app.post('/api/logout', (req, res) => { const u = req.session.user; req.session.destroy(() => { if (u) audit(u, 'LOGOUT', ''); res.json({ ok: true }); }); });
app.get('/api/me', (req, res) => res.json(req.session.user ? { user: req.session.user, name: req.session.name } : null));

// ---------- API de administración ----------
// Los PDF se reciben en memoria y se guardan en Supabase Storage (no se usa el disco del servidor)
const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 1 }, // 50 MB: máximo por archivo en Supabase Storage (plan gratuito)
  fileFilter: (req, f, cb) => cb(null, /\.pdf$/i.test(f.originalname) || f.mimetype === 'application/pdf'),
});

app.get('/api/admin/units', requireAdmin, async (req, res) => {
  res.json((await hazop.listUnits()).map(u => ({ ...u, hasDraft: !!u.draft })));
});
app.post('/api/admin/units', requireAdmin, async (req, res) => {
  const { code, name, area } = req.body || {};
  if (!code || !name) return res.status(400).json({ error: 'Código y nombre son obligatorios' });
  const id = slug(code);
  if (!id) return res.status(400).json({ error: 'Código inválido' });
  const ok = await hazop.createUnit({ id, code: String(code).trim().slice(0, 20), name: String(name).trim().slice(0, 120), area: String(area || '').trim().slice(0, 60) });
  if (!ok) return res.status(409).json({ error: 'Ya existe una unidad con ese código' });
  audit(req.session.user, 'CREAR_UNIDAD', id); res.json({ id });
});
app.patch('/api/admin/units/:id', requireAdmin, async (req, res) => {
  const f = {};
  for (const k of ['name', 'area']) if (typeof req.body?.[k] === 'string') f[k] = req.body[k].trim().slice(0, 120);
  if (!(await hazop.updateUnit(req.params.id, f))) return res.status(404).json({ error: 'No existe' });
  await rebuildIndex(); audit(req.session.user, 'EDITAR_UNIDAD', req.params.id); res.json({ ok: true });
});
app.delete('/api/admin/units/:id', requireAdmin, async (req, res) => {
  const pdfs = await hazop.deleteUnit(req.params.id);
  if (!pdfs) return res.status(404).json({ error: 'No existe' });
  await removePdfs(pdfs);
  await rebuildIndex(); audit(req.session.user, 'ELIMINAR_UNIDAD', req.params.id); res.json({ ok: true });
});

// Carga de PDF -> se procesa y queda como BORRADOR para revisión antes de publicar
const uploadRoute = handler => async (req, res) => {
  try {
    const u = await hazop.getUnit(req.params.id);
    if (!u) throw fail(404, 'Unidad no existe');
    if (!req.file) throw fail(400, 'Adjunte un archivo PDF');
    res.json(await handler(u, req.file.buffer, { original: originalName(req.file), revision: req.body.revision, docTitle: req.body.docTitle, code: req.body.code, name: req.body.name, by: req.session.user }));
  } catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 422).json({ error: e.message || 'No se pudo procesar el PDF' });
  }
};
// multer entrega el nombre en latin1: se recuperan las tildes
const originalName = f => { const n = Buffer.from(f.originalname, 'latin1').toString('utf8'); return n.includes('\ufffd') ? f.originalname : n; };
// HAZOP principal de la unidad, o nueva revisión de un paquete ya creado
app.post('/api/admin/units/:id/upload', requireAdmin, upload.single('pdf'), uploadRoute(loadDraft));
// HAZOP de un paquete: se guarda dentro de la unidad y no toca su HAZOP principal
app.post('/api/admin/units/:id/packages', requireAdmin, upload.single('pdf'), uploadRoute(loadPackage));
app.get('/api/admin/units/:id/draft', requireAdmin, async (req, res) => {
  const u = await hazop.getUnit(req.params.id);
  const d = u?.draft && await hazop.loadRevisionData(u.draft.id);
  if (!d) return res.status(404).json({ error: 'Sin borrador' });
  res.json({ unit: { id: u.id, code: u.code, name: u.name, area: u.area, revision: u.draft.revision, docTitle: u.draft.docTitle, draft: true }, ...d });
});
app.post('/api/admin/units/:id/publish', requireAdmin, async (req, res) => {
  const d = await hazop.publishDraft(req.params.id, req.session.user);
  if (!d) return res.status(400).json({ error: 'No hay borrador para publicar' });
  await rebuildIndex();
  audit(req.session.user, 'PUBLICAR', `${req.params.id} rev=${d.revision}`);
  res.json({ ok: true });
});
app.post('/api/admin/units/:id/discard', requireAdmin, async (req, res) => {
  const pdf = await hazop.discardDraft(req.params.id);
  if (pdf === null) return res.status(400).json({ error: 'No hay borrador' });
  await removePdfs([pdf]);
  audit(req.session.user, 'DESCARTAR_BORRADOR', req.params.id); res.json({ ok: true });
});
app.post('/api/admin/units/:id/unpublish', requireAdmin, async (req, res) => {
  if (!(await hazop.unpublish(req.params.id))) return res.status(400).json({ error: 'No está publicada' });
  await rebuildIndex(); audit(req.session.user, 'DESPUBLICAR', req.params.id); res.json({ ok: true });
});
// Documentos SIF: se procesan y quedan visibles de inmediato en la pestaña SIF de la unidad
app.get('/api/admin/units/:id/sif', requireAdmin, async (req, res) => {
  if (!(await hazop.getUnit(req.params.id))) return res.status(404).json({ error: 'No existe' });
  const v = await SIF.view(req.params.id);
  res.json({ docs: v.docs, total: v.sifs.length, withSil: v.sifs.filter(s => s.silReq).length });
});
app.post('/api/admin/units/:id/sif', requireAdmin, upload.single('pdf'), async (req, res) => {
  try {
    const u = await hazop.getUnit(req.params.id);
    if (!u) throw fail(404, 'Unidad no existe');
    if (!req.file) throw fail(400, 'Adjunte un archivo PDF');
    const r = await SIF.add(u.id, req.file.buffer, { original: req.file.originalname, by: req.session.user, title: String(req.body?.title || '') });
    audit(req.session.user, 'CARGA_SIF', `${u.id} ${req.file.originalname} ${r.doc.kind} ${r.doc.number} sif=${r.doc.count}${r.replaced.length ? ' reemplaza=' + r.replaced.map(d => d.number + ' ' + d.revision).join(',') : ''}`);
    res.json(r);
  } catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 422).json({ error: e.message || 'No se pudo procesar el PDF' });
  }
});
app.delete('/api/admin/units/:id/sif/docs/:doc', requireAdmin, async (req, res) => {
  const d = await SIF.remove(req.params.id, req.params.doc);
  if (!d) return res.status(404).json({ error: 'Documento no encontrado' });
  audit(req.session.user, 'ELIMINAR_SIF', `${req.params.id} ${d.number} ${d.revision}`); res.json({ ok: true });
});
app.get('/api/admin/audit', requireAdmin, async (req, res) => {
  const { rows } = await query('select at, username as user, action, detail from audit_log order by id desc limit 200');
  res.json(rows);
});

// ---------- archivos estáticos ----------
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use((err, req, res, next) => { console.error(err); res.status(err.status || 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'El PDF supera 50 MB' : 'Error interno' }); });

// ---------- arranque ----------
try {
  await ensureSchema();
  await ensureBucket();
  await ensureAdmin();
  await rebuildIndex();
} catch (e) {
  console.error('✘ No se pudo iniciar el portal:', e.message);
  console.error('  Revise DATABASE_URL (Supabase → Connect → Session pooler), SUPABASE_URL y SUPABASE_SERVICE_KEY (clave service_role).');
  process.exit(1);
}
app.listen(PORT, () => {
  console.log(`Portal HAZOP en http://localhost:${PORT}  (admin: http://localhost:${PORT}/admin)`);
  console.log(`  ${published.size} unidad(es) publicada(s) · ${searchIndex.length} causas indexadas`);
});
