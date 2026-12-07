// Carga de un PDF HAZOP: se procesa y queda como BORRADOR de la unidad o de uno de sus paquetes.
// Lo usan el panel de administración y scripts/importar-paquetes.js.
import { parsePhaworks } from '../parser/phaworks.js';
import { putPdf, removePdfs } from './storage.js';
import { audit } from './db.js';
import * as hazop from './hazop-store.js';

export const slug = (s, max = 40) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, max).replace(/^-|-$/g, '');
export const fail = (status, message) => Object.assign(new Error(message), { status });

async function read(buf) {
  if (buf.subarray(0, 5).toString() !== '%PDF-') throw fail(400, 'El archivo no es un PDF válido');
  return parsePhaworks(buf);
}
async function store(u, buf, data, { original = '', revision, docTitle, by }) {
  const key = `hazop/${u.id}/${u.id}_${new Date().toISOString().replace(/[:.]/g, '-')}.pdf`;
  await putPdf(key, buf); // el PDF original se conserva (privado) para trazabilidad
  let r;
  try {
    r = await hazop.saveDraft(u.id, data, { pdfPath: key, original: original.slice(0, 200), revision: String(revision || data.meta.revision || '').slice(0, 60), docTitle: String(docTitle || data.meta.title || '').slice(0, 200), by });
  } catch (e) { await removePdfs([key]); throw e; }
  if (r.oldPdf) await removePdfs([r.oldPdf]); // el borrador anterior se descarta
  audit(by, 'CARGA_PDF', `${u.id} ${original} causas=${data.stats.causes}`);
  return { draft: r.draft, meta: data.meta };
}

// Borrador del HAZOP de `u` (unidad de proceso o paquete existente)
export async function loadDraft(u, buf, info) {
  const data = await read(buf);
  if (!u.parent && data.meta.package) data.warnings.unshift(`Este PDF parece ser el HAZOP de un paquete (${data.meta.package.code || data.meta.title}). Si lo publica aquí reemplazará al HAZOP principal de ${u.code}: descártelo y use “+ Paquetes”.`);
  const got = data.meta.package?.code;
  if (u.parent && got && slug(got) !== slug(u.code)) data.warnings.unshift(`El PDF corresponde a ${got}, no al paquete ${u.code}. Verifique antes de publicar.`);
  return store(u, buf, data, info);
}

// Borrador del HAZOP de un paquete de la unidad `u`. El código sale del título del PDF (o del nombre del
// archivo, o lo indica el administrador). Si el paquete ya existe, queda como nueva revisión suya.
export async function loadPackage(u, buf, info) {
  if (u.parent) throw fail(400, 'Los paquetes se cargan en la unidad de proceso');
  const data = await read(buf);
  const code = String(info.code || data.meta.package?.code || [...new Set(String(info.original).match(/[A-Z0-9]{2,4}-[A-Z]{1,4}-\d{3}/g) || [])].join(' / ')).trim().slice(0, 60);
  if (!slug(code)) throw fail(422, 'No se pudo identificar el código del paquete. Cárguelo solo e indique el código.');
  const name = String(info.name || data.meta.package?.name || data.meta.title || code).trim().slice(0, 120);
  const { id, created } = await hazop.ensurePackage(u.id, { id: `${u.id}--${slug(code, 60)}`, code, name, area: u.area });
  try {
    const pkg = await hazop.getUnit(id);
    if (pkg?.parent !== u.id) throw fail(409, `El código ${code} ya está en uso`);
    return { ...(await store(pkg, buf, data, info)), package: { id, code: pkg.code, name: pkg.name, created } };
  } catch (e) { if (created) await hazop.dropEmptyPackage(id); throw e; }
}
