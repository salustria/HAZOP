// Carga portal-hazop/.env en local (en Render las variables vienen del panel y .env no existe).
// Debe importarse antes que cualquier otro módulo del portal.
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'), quiet: true });

export function requireEnv(...names) {
  const missing = names.filter(n => !String(process.env[n] || '').trim());
  if (missing.length) {
    console.error(`✘ Faltan variables de entorno: ${missing.join(', ')}. Revise portal-hazop/.env (local) o Environment en Render.`);
    process.exit(1);
  }
}
