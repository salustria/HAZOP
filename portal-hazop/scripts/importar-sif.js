// Carga documentos SIF (SRS y/o Verificación SIL en PDF) a una unidad desde la terminal.
// Uso:  npm run importar-sif -- <id-unidad> <archivo1.pdf> [archivo2.pdf …]
// Ej.:  npm run importar-sif -- fcc-rg1 "SRS FCC.pdf" "Verificacion SIL FCC.pdf"
// Lo mismo puede hacerse desde el panel de administración (botón “Documentos SIF”).
import { requireEnv } from '../lib/env.js';
import fs from 'fs';
import path from 'path';
import { pool, query, audit } from '../lib/db.js';
import { sifStore as store } from '../lib/sif-store.js';

requireEnv('DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY');
const [unit, ...files] = process.argv.slice(2);
if (!unit || !files.length) { console.error('Uso: npm run importar-sif -- <id-unidad> <archivo.pdf> [...]'); process.exit(1); }
const units = (await query('select id from units order by id')).rows.map(r => r.id);
if (!units.includes(unit)) { console.error(`No existe la unidad "${unit}". Unidades: ${units.join(', ')}`); await pool.end(); process.exit(1); }

for (const f of files) {
  try {
    const r = await store.add(unit, fs.readFileSync(f), { original: path.basename(f), by: 'terminal' });
    console.log(`✔ ${path.basename(f)} → ${r.doc.kind === 'reference' ? `Documento de consulta “${r.doc.title}”` : `${r.doc.kind === 'srs' ? 'SRS' : 'Verificación SIL'} ${r.doc.number} ${r.doc.revision} · ${r.doc.count} SIF`}${r.replaced.length ? ` · reemplaza ${r.replaced.map(d => d.number).join(', ')}` : ''}`);
    r.doc.warnings.forEach(w => console.log('  ⚠ ' + w));
    await audit('terminal', 'CARGA_SIF', `${unit} ${path.basename(f)} ${r.doc.kind} ${r.doc.number} sif=${r.doc.count}`);
  } catch (e) { console.error(`✘ ${path.basename(f)}: ${e.message}`); process.exitCode = 1; }
}
const v = await store.view(unit);
console.log(`\nUnidad ${unit}: ${v.sifs.filter(s => s.silReq).length} SIF con SIL requerido · ${v.sifs.filter(s => !s.silReq).length} enclavamientos sin SIL · ${v.docs.length} documento(s).`);
await pool.end();
