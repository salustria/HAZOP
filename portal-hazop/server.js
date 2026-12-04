// Portal HAZOP-SIL · Consulta operativa
// - Consulta pública (sin login) de los HAZOP publicados.
// - Panel de administrador (con login) para cargar los PDF PHAWorks de cada unidad.
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { parsePhaworks } from './parser/phaworks.js';
import { sifStore } from './lib/sif-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const DIRS = { units: path.join(DATA, 'units'), pdf: path.join(DATA, 'pdf'), tmp: path.join(DATA, 'tmp') };
Object.values(DIRS).forEach(d => fs.mkdirSync(d, { recursive: true }));
const CATALOG = path.join(DATA, 'catalog.json');
const USERS = path.join(DATA, 'users.json');
const AUDIT = path.join(DATA, 'audit.log');
const SIF = sifStore(DATA);

// ---------- utilidades de almacenamiento (archivos JSON) ----------
const readJSON = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const writeJSON = (f, v) => { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v, null, 1)); fs.renameSync(tmp, f); };
const catalog = () => readJSON(CATALOG, []);
const saveCatalog = c => writeJSON(CATALOG, c);
const audit = (user, action, detail) => fs.appendFileSync(AUDIT, `${new Date().toISOString()}\t${user}\t${action}\t${detail}\n`);
const slug = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const unitFile = (id, kind) => path.join(DIRS.units, `${id}.${kind}.json`); // kind: published | draft

// Índice en memoria para la búsqueda global entre unidades publicadas
let searchIndex = [];
// Riesgo crítico de una causa = menor nivel de riesgo entre sus consecuencias (1 = mayor riesgo según la matriz)
const critLevel = s => { const rs = s.cons.map(c => +c.risk).filter(r => r >= 1 && r <= 5); return rs.length ? Math.min(...rs) : 0; };
const highCount = {}; // causas con riesgo crítico 1–2 por unidad (se recalcula desde los datos publicados)
function rebuildIndex() {
  searchIndex = [];
  for (const u of catalog().filter(u => u.published)) {
    const d = readJSON(unitFile(u.id, 'published'), null);
    if (!d) continue;
    const nodeName = Object.fromEntries(d.nodes.map(n => [n.id, n.name]));
    highCount[u.id] = d.scenarios.filter(s => { const c = critLevel(s); return c && c <= 2; }).length;
    for (const s of d.scenarios) {
      const txt = [s.cause, s.notes, ...s.cons.map(c => c.text), ...s.cons.flatMap(c => c.sg.map(g => g.text)), nodeName[s.node]].join(' ');
      searchIndex.push({ unit: u.id, unitCode: u.code, unitName: u.name, node: s.node, nodeName: nodeName[s.node], id: s.id, dev: s.dev, cause: s.cause,
        rs: s.cons.filter(c => +c.risk).map(c => ({ risk: +c.risk, sev: c.sev, lik: c.lik })), crit: critLevel(s), hay: txt.toLowerCase(), hayN: txt.toLowerCase().replace(/[^a-z0-9]/g, '') });
    }
  }
}
rebuildIndex();

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'] } },
}));
app.use(express.json({ limit: '200kb' }));
const secret = process.env.SESSION_SECRET || (() => {
  const f = path.join(DATA, '.session-secret');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(f, 'utf8');
})();
app.use(session({
  name: 'hazop.sid', secret, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE === '1', maxAge: 8 * 3600 * 1000 },
}));

// Protección CSRF simple: toda petición de admin que modifica datos debe traer este encabezado
const requireAdmin = (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'Sesión no iniciada' });
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'hazop-admin') return res.status(403).json({ error: 'Solicitud rechazada' });
  next();
};

// ---------- API pública (sin login) ----------
app.get('/api/units', (req, res) => {
  res.json(catalog().map(u => ({ id: u.id, code: u.code, name: u.name, area: u.area, published: !!u.published,
    revision: u.published?.revision, docTitle: u.published?.docTitle, publishedAt: u.published?.at, hasPdf: !!(u.published?.file && fs.existsSync(path.join(DIRS.pdf, path.basename(u.published.file)))), stats: u.published && { ...u.published.stats, high: highCount[u.id] ?? u.published.stats?.high } })));
});
app.get('/api/units/:id', (req, res) => {
  const u = catalog().find(x => x.id === req.params.id && x.published);
  if (!u) return res.status(404).json({ error: 'Unidad no encontrada o sin HAZOP publicado' });
  const d = readJSON(unitFile(u.id, 'published'), null);
  if (!d) return res.status(404).json({ error: 'Datos no disponibles' });
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ unit: { id: u.id, code: u.code, name: u.name, area: u.area, revision: u.published.revision, docTitle: u.published.docTitle, publishedAt: u.published.at }, ...d });
});
// Descarga pública del PDF de la revisión publicada (borradores e historial siguen siendo privados)
app.get('/api/units/:id/pdf', (req, res) => {
  const u = catalog().find(x => x.id === req.params.id && x.published);
  const file = u?.published?.file && path.join(DIRS.pdf, path.basename(u.published.file));
  if (!file || !fs.existsSync(file)) return res.status(404).json({ error: 'Documento no disponible' });
  const name = [u.code, u.published.docTitle, u.published.revision].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 150) + '.pdf';
  res.download(file, name, { headers: { 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' } });
});
// SIF de la unidad (unión de SRS + verificaciones SIL cargadas) y sus documentos fuente
app.get('/api/units/:id/sif', (req, res) => {
  const u = catalog().find(x => x.id === req.params.id && x.published);
  if (!u) return res.status(404).json({ error: 'Unidad no encontrada o sin HAZOP publicado' });
  res.set('Cache-Control', 'public, max-age=300');
  res.json(SIF.view(u.id));
});
// Documento SIF en el visor de PDF del navegador (se abre en la página indicada con #page=N)
app.get('/api/units/:id/sif/docs/:doc', (req, res) => {
  const u = catalog().find(x => x.id === req.params.id && x.published);
  const f = u && SIF.pdfPath(u.id, req.params.doc);
  if (!f) return res.status(404).json({ error: 'Documento no disponible' });
  const name = ([f.doc.number, f.doc.revision].filter(Boolean).join(' ') || f.doc.title || '').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 150) || 'documento-sif';
  res.removeHeader('Content-Security-Policy');   // la CSP del portal bloquea el visor de PDF integrado del navegador
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name}.pdf"`, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(f.file);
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
  const u = readJSON(USERS, []).find(x => x.user === String(user || '').toLowerCase());
  if (!u || !(await bcrypt.compare(String(password || ''), u.hash))) { audit(String(user || '?'), 'LOGIN_FALLIDO', req.ip); return res.status(401).json({ error: 'Usuario o contraseña incorrectos' }); }
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: 'Error de sesión' });
    req.session.user = u.user; req.session.name = u.name || u.user;
    audit(u.user, 'LOGIN', req.ip);
    res.json({ user: u.user, name: req.session.name });
  });
});
app.post('/api/logout', (req, res) => { const u = req.session.user; req.session.destroy(() => { if (u) audit(u, 'LOGOUT', ''); res.json({ ok: true }); }); });
app.get('/api/me', (req, res) => res.json(req.session.user ? { user: req.session.user, name: req.session.name } : null));

// ---------- API de administración ----------
const upload = multer({
  dest: DIRS.tmp, limits: { fileSize: 60 * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) => cb(null, /\.pdf$/i.test(f.originalname) || f.mimetype === 'application/pdf'),
});

app.get('/api/admin/units', requireAdmin, (req, res) => {
  res.json(catalog().map(u => ({ ...u, hasDraft: fs.existsSync(unitFile(u.id, 'draft')) })));
});
app.post('/api/admin/units', requireAdmin, (req, res) => {
  const { code, name, area } = req.body || {};
  if (!code || !name) return res.status(400).json({ error: 'Código y nombre son obligatorios' });
  const c = catalog(); const id = slug(code);
  if (!id) return res.status(400).json({ error: 'Código inválido' });
  if (c.some(u => u.id === id)) return res.status(409).json({ error: 'Ya existe una unidad con ese código' });
  c.push({ id, code: String(code).trim().slice(0, 20), name: String(name).trim().slice(0, 120), area: String(area || '').trim().slice(0, 60), published: null, draft: null, history: [] });
  c.sort((a, b) => a.code.localeCompare(b.code)); saveCatalog(c);
  audit(req.session.user, 'CREAR_UNIDAD', id); res.json({ id });
});
app.patch('/api/admin/units/:id', requireAdmin, (req, res) => {
  const c = catalog(); const u = c.find(x => x.id === req.params.id);
  if (!u) return res.status(404).json({ error: 'No existe' });
  for (const k of ['name', 'area']) if (typeof req.body?.[k] === 'string') u[k] = req.body[k].trim().slice(0, 120);
  saveCatalog(c); audit(req.session.user, 'EDITAR_UNIDAD', u.id); res.json({ ok: true });
});
app.delete('/api/admin/units/:id', requireAdmin, (req, res) => {
  const c = catalog(); const i = c.findIndex(x => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'No existe' });
  const [u] = c.splice(i, 1); saveCatalog(c);
  for (const k of ['published', 'draft']) fs.rmSync(unitFile(u.id, k), { force: true });
  rebuildIndex(); audit(req.session.user, 'ELIMINAR_UNIDAD', u.id); res.json({ ok: true });
});

// Carga de PDF -> se procesa y queda como BORRADOR para revisión antes de publicar
app.post('/api/admin/units/:id/upload', requireAdmin, upload.single('pdf'), async (req, res) => {
  const tmp = req.file?.path;
  try {
    const c = catalog(); const u = c.find(x => x.id === req.params.id);
    if (!u) throw Object.assign(new Error('Unidad no existe'), { status: 404 });
    if (!req.file) throw Object.assign(new Error('Adjunte un archivo PDF'), { status: 400 });
    const buf = fs.readFileSync(tmp);
    if (buf.subarray(0, 5).toString() !== '%PDF-') throw Object.assign(new Error('El archivo no es un PDF válido'), { status: 400 });
    const data = await parsePhaworks(buf);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const pdfName = `${u.id}_${stamp}.pdf`;
    fs.renameSync(tmp, path.join(DIRS.pdf, pdfName)); // el PDF original se conserva (privado) para trazabilidad
    writeJSON(unitFile(u.id, 'draft'), data);
    u.draft = { file: pdfName, original: req.file.originalname.slice(0, 200), revision: String(req.body.revision || data.meta.revision || '').slice(0, 60),
      docTitle: String(req.body.docTitle || data.meta.title || '').slice(0, 200), at: new Date().toISOString(), by: req.session.user, stats: data.stats, warnings: data.warnings };
    saveCatalog(c);
    audit(req.session.user, 'CARGA_PDF', `${u.id} ${req.file.originalname} causas=${data.stats.causes}`);
    res.json({ draft: u.draft, meta: data.meta });
  } catch (e) {
    if (tmp) fs.rmSync(tmp, { force: true });
    res.status(e.status || 422).json({ error: e.message || 'No se pudo procesar el PDF' });
  }
});
app.get('/api/admin/units/:id/draft', requireAdmin, (req, res) => {
  const d = readJSON(unitFile(req.params.id, 'draft'), null);
  if (!d) return res.status(404).json({ error: 'Sin borrador' });
  const u = catalog().find(x => x.id === req.params.id);
  res.json({ unit: { id: u.id, code: u.code, name: u.name, area: u.area, revision: u.draft?.revision, docTitle: u.draft?.docTitle, draft: true }, ...d });
});
app.post('/api/admin/units/:id/publish', requireAdmin, (req, res) => {
  const c = catalog(); const u = c.find(x => x.id === req.params.id);
  if (!u?.draft) return res.status(400).json({ error: 'No hay borrador para publicar' });
  if (u.published) u.history.unshift({ ...u.published, replacedAt: new Date().toISOString() });
  u.published = { ...u.draft, at: new Date().toISOString(), publishedBy: req.session.user };
  u.draft = null;
  fs.renameSync(unitFile(u.id, 'draft'), unitFile(u.id, 'published'));
  saveCatalog(c); rebuildIndex();
  audit(req.session.user, 'PUBLICAR', `${u.id} rev=${u.published.revision}`);
  res.json({ ok: true });
});
app.post('/api/admin/units/:id/discard', requireAdmin, (req, res) => {
  const c = catalog(); const u = c.find(x => x.id === req.params.id);
  if (!u?.draft) return res.status(400).json({ error: 'No hay borrador' });
  u.draft = null; fs.rmSync(unitFile(u.id, 'draft'), { force: true }); saveCatalog(c);
  audit(req.session.user, 'DESCARTAR_BORRADOR', u.id); res.json({ ok: true });
});
app.post('/api/admin/units/:id/unpublish', requireAdmin, (req, res) => {
  const c = catalog(); const u = c.find(x => x.id === req.params.id);
  if (!u?.published) return res.status(400).json({ error: 'No está publicada' });
  u.history.unshift({ ...u.published, replacedAt: new Date().toISOString(), unpublished: true });
  u.published = null; fs.rmSync(unitFile(u.id, 'published'), { force: true });
  saveCatalog(c); rebuildIndex(); audit(req.session.user, 'DESPUBLICAR', u.id); res.json({ ok: true });
});
// Documentos SIF: se procesan y quedan visibles de inmediato en la pestaña SIF de la unidad
app.get('/api/admin/units/:id/sif', requireAdmin, (req, res) => {
  if (!catalog().some(x => x.id === req.params.id)) return res.status(404).json({ error: 'No existe' });
  const v = SIF.view(req.params.id);
  res.json({ docs: v.docs, total: v.sifs.length, withSil: v.sifs.filter(s => s.silReq).length });
});
app.post('/api/admin/units/:id/sif', requireAdmin, upload.single('pdf'), async (req, res) => {
  const tmp = req.file?.path;
  try {
    const u = catalog().find(x => x.id === req.params.id);
    if (!u) throw Object.assign(new Error('Unidad no existe'), { status: 404 });
    if (!req.file) throw Object.assign(new Error('Adjunte un archivo PDF'), { status: 400 });
    const r = await SIF.add(u.id, fs.readFileSync(tmp), { original: req.file.originalname, by: req.session.user, title: String(req.body?.title || '') });
    audit(req.session.user, 'CARGA_SIF', `${u.id} ${req.file.originalname} ${r.doc.kind} ${r.doc.number} sif=${r.doc.count}${r.replaced.length ? ' reemplaza=' + r.replaced.map(d => d.number + ' ' + d.revision).join(',') : ''}`);
    res.json(r);
  } catch (e) {
    res.status(e.status || 422).json({ error: e.message || 'No se pudo procesar el PDF' });
  } finally { if (tmp) fs.rmSync(tmp, { force: true }); }
});
app.delete('/api/admin/units/:id/sif/docs/:doc', requireAdmin, (req, res) => {
  const d = SIF.remove(req.params.id, req.params.doc);
  if (!d) return res.status(404).json({ error: 'Documento no encontrado' });
  audit(req.session.user, 'ELIMINAR_SIF', `${req.params.id} ${d.number} ${d.revision}`); res.json({ ok: true });
});
app.get('/api/admin/audit', requireAdmin, (req, res) => {
  const lines = fs.existsSync(AUDIT) ? fs.readFileSync(AUDIT, 'utf8').trim().split('\n').slice(-200).reverse() : [];
  res.json(lines.filter(Boolean).map(l => { const [at, user, action, detail] = l.split('\t'); return { at, user, action, detail }; }));
});

// ---------- archivos estáticos ----------
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use((err, req, res, next) => { console.error(err); res.status(err.status || 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'El PDF supera 60 MB' : 'Error interno' }); });

app.listen(PORT, () => {
  console.log(`Portal HAZOP en http://localhost:${PORT}  (admin: http://localhost:${PORT}/admin)`);
  if (!readJSON(USERS, []).length) console.log('⚠  No hay administradores. Cree uno con:  npm run crear-admin');
});
