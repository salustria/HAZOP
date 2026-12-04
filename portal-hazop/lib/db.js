// Conexión a PostgreSQL (Supabase) mediante DATABASE_URL.
// En Render use la cadena del "Session pooler" de Supabase (IPv4); la conexión directa es solo IPv6.
import { requireEnv } from './env.js';
import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function connectionConfig() {
  requireEnv('DATABASE_URL');
  let url;
  try { url = new URL(process.env.DATABASE_URL); } catch { url = null; }
  if (!url || /\.\.\.|[<>]/.test(url.hostname) || /YOUR-PASSWORD|^<.*>$/i.test(decodeURIComponent(url.password))) {
    console.error('✘ DATABASE_URL está incompleta o tiene texto de ejemplo ("...", "<…>" o "[YOUR-PASSWORD]").');
    console.error('  Cópiela entera desde Supabase → Connect → Session pooler, con el botón de copiar, y ponga su contraseña de la base.');
    process.exit(1);
  }
  // sslmode en la URL haría que pg ignore la opción ssl de abajo
  url.searchParams.delete('sslmode');
  // DATABASE_SSL=disable solo para un Postgres local de pruebas. Supabase exige SSL; su certificado
  // lo firma la CA propia de Supabase, por eso no se valida contra las CA públicas.
  const ssl = process.env.DATABASE_SSL === 'disable' ? false : { rejectUnauthorized: false };
  return { connectionString: url.toString(), ssl, max: Number(process.env.DATABASE_POOL_MAX) || 5, idleTimeoutMillis: 30_000 };
}

export const pool = new pg.Pool(connectionConfig());
pool.on('error', err => console.error('Error en conexión inactiva de Postgres:', err.message));

export const query = (text, params) => pool.query(text, params);

// Ejecuta fn(client) dentro de una transacción
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const r = await fn(client);
    await client.query('commit');
    return r;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  } finally { client.release(); }
}

// Crea las tablas si no existen (supabase/schema.sql es idempotente)
export async function ensureSchema() {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');
  await pool.query(sql);
}

export const audit = (user, action, detail = '') =>
  query('insert into audit_log (username, action, detail) values ($1, $2, $3)', [String(user || '').slice(0, 60), action, String(detail || '').slice(0, 1000)])
    .catch(e => console.error('No se pudo registrar en la bitácora:', e.message));
