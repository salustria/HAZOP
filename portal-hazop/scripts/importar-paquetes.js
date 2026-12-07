// Carga los HAZOP de paquetes (PDF PHAWorks) dentro de una unidad, desde la terminal.
// Uso:  npm run importar-paquetes -- <id-unidad> [--publicar] <archivo1.pdf> [archivo2.pdf …]
// Sin --publicar quedan como borrador, para revisarlos en el panel. Si el portal está en marcha, reinícielo después de publicar.
import { requireEnv } from '../lib/env.js';
import fs from 'fs';
import path from 'path';
import { pool, ensureSchema, audit } from '../lib/db.js';
import * as hazop from '../lib/hazop-store.js';
import { loadPackage } from '../lib/hazop-upload.js';

requireEnv('DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY');
const args = process.argv.slice(2), publish = args.includes('--publicar');
const [unit, ...files] = args.filter(a => a !== '--publicar');
if (!unit || !files.length) { console.error('Uso: npm run importar-paquetes -- <id-unidad> [--publicar] <archivo.pdf> [...]'); process.exit(1); }
await ensureSchema();
const u = await hazop.getUnit(unit);
if (!u || u.parent) { console.error(`No existe la unidad de proceso "${unit}".`); await pool.end(); process.exit(1); }
for (const f of files) {
  const original = path.basename(f).replace(/^[0-9a-f]{8}-/, '');
  try {
    const r = await loadPackage(u, fs.readFileSync(f), { original, by: 'terminal' });
    if (publish) { const d = await hazop.publishDraft(r.package.id, 'terminal'); await audit('terminal', 'PUBLICAR', `${r.package.id} rev=${d.revision}`); }
    const s = r.draft.stats;
    console.log(`✔ ${r.package.code} · ${r.package.name}\n  ${s.nodes} nodos · ${s.causes} causas · ${s.safeguards} salvaguardas · ${publish ? 'publicado' : 'borrador'}`);
    r.draft.warnings.forEach(w => console.log('  ⚠ ' + w));
  } catch (e) { console.error(`✘ ${original}: ${e.message}`); process.exitCode = 1; }
}
await pool.end();
