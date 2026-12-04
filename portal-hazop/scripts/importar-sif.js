// Carga documentos SIF (SRS y/o Verificación SIL en PDF) a una unidad desde la terminal.
// Uso:  npm run importar-sif -- <id-unidad> <archivo1.pdf> [archivo2.pdf …]
// Ej.:  npm run importar-sif -- fcc-rg1 "SRS FCC.pdf" "Verificacion SIL FCC.pdf"
// Lo mismo puede hacerse desde el panel de administración (botón “Documentos SIF”).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { sifStore } from '../lib/sif-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const [unit, ...files] = process.argv.slice(2);
if (!unit || !files.length) { console.error('Uso: npm run importar-sif -- <id-unidad> <archivo.pdf> [...]'); process.exit(1); }
const catalog = JSON.parse(fs.readFileSync(path.join(DATA, 'catalog.json'), 'utf8'));
if (!catalog.some(u => u.id === unit)) { console.error(`No existe la unidad "${unit}". Unidades: ${catalog.map(u => u.id).join(', ')}`); process.exit(1); }

const store = sifStore(DATA);
for (const f of files) {
  try {
    const r = await store.add(unit, fs.readFileSync(f), { original: path.basename(f), by: 'terminal' });
    console.log(`✔ ${path.basename(f)} → ${r.doc.kind === 'reference' ? `Documento de consulta “${r.doc.title}”` : `${r.doc.kind === 'srs' ? 'SRS' : 'Verificación SIL'} ${r.doc.number} ${r.doc.revision} · ${r.doc.count} SIF`}${r.replaced.length ? ` · reemplaza ${r.replaced.map(d => d.number).join(', ')}` : ''}`);
    r.doc.warnings.forEach(w => console.log('  ⚠ ' + w));
    fs.appendFileSync(path.join(DATA, 'audit.log'), `${new Date().toISOString()}\tterminal\tCARGA_SIF\t${unit} ${path.basename(f)} ${r.doc.kind} ${r.doc.number} sif=${r.doc.count}\n`);
  } catch (e) { console.error(`✘ ${path.basename(f)}: ${e.message}`); process.exitCode = 1; }
}
const v = store.view(unit);
console.log(`\nUnidad ${unit}: ${v.sifs.filter(s => s.silReq).length} SIF con SIL requerido · ${v.sifs.filter(s => !s.silReq).length} enclavamientos sin SIL · ${v.docs.length} documento(s).`);
