// Vuelve a leer los documentos SIF ya cargados (todas las unidades o las indicadas) con el lector actual.
// Útil después de mejorar parser/sif.js: no hace falta volver a subir los PDF.
// Uso:  npm run reprocesar-sif [-- <id-unidad> …]
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { sifStore } from '../lib/sif-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const catalog = JSON.parse(fs.readFileSync(path.join(DATA, 'catalog.json'), 'utf8'));
const units = process.argv.slice(2).length ? process.argv.slice(2) : catalog.map(u => u.id);
const store = sifStore(DATA);
for (const unit of units) {
  if (!catalog.some(u => u.id === unit)) { console.error(`No existe la unidad "${unit}".`); process.exitCode = 1; continue; }
  if (!store.list(unit).length) continue;
  console.log(`Unidad ${unit}:`);
  for (const r of await store.reprocess(unit)) {
    if (r.error) { console.log(`  ✘ ${r.doc.number || r.doc.title}: ${r.error}`); continue; }
    const d = r.doc, kind = { srs: 'SRS', verification: 'Verificación SIL', reference: 'Consulta' }[d.kind];
    console.log(`  ✔ ${d.number || d.title} → ${kind}${d.kind !== 'reference' ? ` · ${d.count} SIF` : ''}${r.was !== d.kind ? ` (antes: ${r.was})` : ''}`);
    d.warnings.forEach(w => console.log('    ⚠ ' + w));
  }
  const v = store.view(unit);
  console.log(`  → ${v.sifs.filter(s => s.silReq).length} SIF con SIL requerido · ${v.sifs.filter(s => !s.silReq).length} sin SIL`);
  fs.appendFileSync(path.join(DATA, 'audit.log'), `${new Date().toISOString()}\tterminal\tREPROCESAR_SIF\t${unit}\n`);
}
