// Documentos SIF de cada unidad (SRS, verificaciones SIL y documentos de consulta).
//   Tabla sif_documents           → metadatos + SIF extraídas de cada documento (jsonb)
//   Storage hazop-pdfs/sif/<unidad>/<doc>.pdf → PDF original, visible desde la consulta
// La lista que ve el operador se arma uniendo todos los documentos de la unidad (mergeSifDocs).
import { parseSifPdf, mergeSifDocs } from '../parser/sif.js';
import { query, tx } from './db.js';
import { putPdf, getPdf, removePdfs } from './storage.js';

const safeId = s => String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
export const sifPdfKey = (unit, docId) => `sif/${safeId(unit)}/${safeId(docId)}.pdf`;
const meta = d => ({ id: d.id, kind: d.kind, number: d.number, revision: d.revision, title: d.title, pages: d.pages, original: d.original, at: d.at, by: d.by, count: d.sifs.length, warnings: d.warnings || [] });
const ORD = { srs: 0, verification: 1, reference: 2 };
const sortDocs = docs => docs.sort((a, b) => (ORD[a.kind] ?? 3) - (ORD[b.kind] ?? 3) || (a.number || a.title).localeCompare(b.number || b.title));

const fromRow = r => ({ id: r.id, kind: r.kind, number: r.number, revision: r.revision, title: r.title, pages: r.pages, sifs: r.sifs, warnings: r.warnings,
  original: r.original_name, at: r.uploaded_at instanceof Date ? r.uploaded_at.toISOString() : r.uploaded_at, by: r.uploaded_by, pdfPath: r.pdf_path });
const loadDocs = async unit => sortDocs((await query('select * from sif_documents where unit_id = $1', [unit])).rows.map(fromRow));

// Inserta un documento ya procesado (también lo usa el script de migración)
export async function insertSifDoc(c, unit, doc, pdfPath) {
  await c.query(`insert into sif_documents (unit_id, id, kind, number, revision, title, pages, original_name, uploaded_at, uploaded_by, pdf_path, warnings, sifs)
    values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9::timestamptz, now()), $10, $11, $12, $13)`,
  [unit, doc.id, doc.kind, doc.number || '', doc.revision || '', doc.title || '', doc.pages ?? null, String(doc.original || '').slice(0, 200), doc.at ?? null, doc.by || '',
    pdfPath, JSON.stringify(doc.warnings || []), JSON.stringify(doc.sifs || [])]);
}

export const sifStore = {
  // PDF de un documento: { doc, buf } o null
  async pdf(unit, docId) {
    const { rows: [r] } = await query('select * from sif_documents where unit_id = $1 and id = $2', [unit, docId]);
    if (!r?.pdf_path) return null;
    const buf = await getPdf(r.pdf_path);
    return buf ? { doc: fromRow(r), buf } : null;
  },
  // Lista pública: SIF unidas + documentos fuente
  async view(unit) {
    const docs = await loadDocs(unit);
    return { docs: docs.map(meta), sifs: mergeSifDocs(docs) };
  },
  async list(unit) { return (await loadDocs(unit)).map(meta); },
  // Procesa y guarda un PDF. Si ya hay un documento con el mismo número, lo reemplaza (nueva revisión).
  async add(unit, buf, { original = '', by = '', title = '' } = {}) {
    if (buf.subarray(0, 5).toString() !== '%PDF-') throw Object.assign(new Error('El archivo no es un PDF válido'), { status: 400 });
    const parsed = await parseSifPdf(buf);
    // Documento de consulta: título indicado por el administrador o, si no, el nombre del archivo
    if (parsed.kind === 'reference') parsed.title = String(title).trim().slice(0, 200) || String(original).replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 200) || 'Documento';
    else if (String(title).trim()) parsed.title = String(title).trim().slice(0, 200);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const id = safeId(`${parsed.number || parsed.kind}-${stamp}`);
    const doc = { id, ...parsed, original: String(original).slice(0, 200), at: new Date().toISOString(), by };
    const key = sifPdfKey(unit, id);
    await putPdf(key, buf);
    let replaced;
    try {
      replaced = await tx(async c => {
        const { rows } = parsed.number
          ? await c.query('delete from sif_documents where unit_id = $1 and number = $2 returning *', [unit, parsed.number])
          : { rows: [] };
        await insertSifDoc(c, unit, doc, key);
        return rows.map(fromRow);
      });
    } catch (e) { await removePdfs([key]); throw e; }
    await removePdfs(replaced.map(r => r.pdfPath));
    return { doc: meta(doc), replaced: replaced.map(meta) };
  },
  // Vuelve a leer los PDF ya cargados con el lector actual (tras mejoras del parser), sin cambiar ids ni archivos.
  async reprocess(unit) {
    const out = [];
    for (const d of await loadDocs(unit)) {
      const buf = d.pdfPath && await getPdf(d.pdfPath);
      if (!buf) { out.push({ doc: meta(d), error: 'falta el PDF' }); continue; }
      const parsed = await parseSifPdf(buf);
      const was = d.kind;
      // Título: el del administrador / archivo se conserva para documentos de consulta
      if (parsed.kind === 'reference') parsed.title = d.title;
      else if (was !== 'reference' && d.title) parsed.title = d.title;
      Object.assign(d, parsed);
      await query('update sif_documents set kind = $3, number = $4, revision = $5, title = $6, pages = $7, warnings = $8, sifs = $9 where unit_id = $1 and id = $2',
        [unit, d.id, d.kind, d.number || '', d.revision || '', d.title || '', d.pages ?? null, JSON.stringify(d.warnings || []), JSON.stringify(d.sifs || [])]);
      out.push({ doc: meta(d), was });
    }
    return out;
  },
  async remove(unit, docId) {
    const { rows: [r] } = await query('delete from sif_documents where unit_id = $1 and id = $2 returning *', [unit, docId]);
    if (!r) return null;
    await removePdfs([r.pdf_path]);
    return meta(fromRow(r));
  },
};
