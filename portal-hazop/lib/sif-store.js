// Almacenamiento de los documentos SIF de cada unidad.
//   data/sif/<unidad>/index.json  → documentos cargados (metadatos + SIF extraídas de cada uno)
//   data/sif/<unidad>/<doc>.pdf   → PDF original, visible desde la consulta
// La lista que ve el operador se arma uniendo todos los documentos de la unidad (mergeSifDocs).
import fs from 'fs';
import path from 'path';
import { parseSifPdf, mergeSifDocs } from '../parser/sif.js';

const safeId = s => String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

export function sifStore(dataDir) {
  const root = path.join(dataDir, 'sif');
  fs.mkdirSync(root, { recursive: true });
  const dir = unit => path.join(root, safeId(unit));
  const indexFile = unit => path.join(dir(unit), 'index.json');
  const read = unit => { try { return JSON.parse(fs.readFileSync(indexFile(unit), 'utf8')); } catch { return { docs: [] }; } };
  const write = (unit, v) => { fs.mkdirSync(dir(unit), { recursive: true }); const f = indexFile(unit), tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v)); fs.renameSync(tmp, f); };
  const meta = d => ({ id: d.id, kind: d.kind, number: d.number, revision: d.revision, title: d.title, pages: d.pages, original: d.original, at: d.at, by: d.by, count: d.sifs.length, warnings: d.warnings || [] });

  return {
    pdfPath(unit, docId) {
      const d = read(unit).docs.find(x => x.id === docId);
      const f = d && path.join(dir(unit), `${safeId(d.id)}.pdf`);
      return f && fs.existsSync(f) ? { file: f, doc: d } : null;
    },
    // Lista pública: SIF unidas + documentos fuente
    view(unit) {
      const idx = read(unit);
      return { docs: idx.docs.map(meta), sifs: mergeSifDocs(idx.docs) };
    },
    list(unit) { return read(unit).docs.map(meta); },
    // Procesa y guarda un PDF. Si ya hay un documento con el mismo número, lo reemplaza (nueva revisión).
    async add(unit, buf, { original = '', by = '', title = '' } = {}) {
      if (buf.subarray(0, 5).toString() !== '%PDF-') throw Object.assign(new Error('El archivo no es un PDF válido'), { status: 400 });
      const parsed = await parseSifPdf(buf);
      // Documento de consulta: título indicado por el administrador o, si no, el nombre del archivo
      if (parsed.kind === 'reference') parsed.title = String(title).trim().slice(0, 200) || String(original).replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 200) || 'Documento';
      else if (String(title).trim()) parsed.title = String(title).trim().slice(0, 200);
      const idx = read(unit);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const id = safeId(`${parsed.number || parsed.kind}-${stamp}`);
      const replaced = parsed.number ? idx.docs.filter(d => d.number === parsed.number) : [];
      fs.mkdirSync(dir(unit), { recursive: true });
      fs.writeFileSync(path.join(dir(unit), `${id}.pdf`), buf);
      for (const r of replaced) fs.rmSync(path.join(dir(unit), `${safeId(r.id)}.pdf`), { force: true });
      idx.docs = idx.docs.filter(d => !replaced.includes(d));
      const doc = { id, ...parsed, original: String(original).slice(0, 200), at: new Date().toISOString(), by };
      idx.docs.push(doc);
      const ord = { srs: 0, verification: 1, reference: 2 };
      idx.docs.sort((a, b) => (ord[a.kind] ?? 3) - (ord[b.kind] ?? 3) || (a.number || a.title).localeCompare(b.number || b.title));
      write(unit, idx);
      return { doc: meta(doc), replaced: replaced.map(meta) };
    },
    // Vuelve a leer los PDF ya cargados con el lector actual (tras mejoras del parser), sin cambiar ids ni archivos.
    async reprocess(unit) {
      const idx = read(unit); const out = [];
      for (const d of idx.docs) {
        const f = path.join(dir(unit), `${safeId(d.id)}.pdf`);
        if (!fs.existsSync(f)) { out.push({ doc: meta(d), error: 'falta el PDF' }); continue; }
        const parsed = await parseSifPdf(fs.readFileSync(f));
        const was = d.kind;
        // Título: el del administrador / archivo se conserva para documentos de consulta
        if (parsed.kind === 'reference') parsed.title = d.title;
        else if (was !== 'reference' && d.title) parsed.title = d.title;
        Object.assign(d, parsed);
        out.push({ doc: meta(d), was });
      }
      const ord = { srs: 0, verification: 1, reference: 2 };
      idx.docs.sort((a, b) => (ord[a.kind] ?? 3) - (ord[b.kind] ?? 3) || (a.number || a.title).localeCompare(b.number || b.title));
      write(unit, idx);
      return out;
    },
    remove(unit, docId) {
      const idx = read(unit); const d = idx.docs.find(x => x.id === docId);
      if (!d) return null;
      idx.docs = idx.docs.filter(x => x !== d);
      fs.rmSync(path.join(dir(unit), `${safeId(d.id)}.pdf`), { force: true });
      write(unit, idx);
      return meta(d);
    },
  };
}
