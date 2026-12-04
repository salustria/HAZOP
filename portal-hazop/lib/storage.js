// PDF en Supabase Storage (bucket privado). Solo el servidor accede, con la service key.
import { createClient } from '@supabase/supabase-js';

export const BUCKET = process.env.SUPABASE_BUCKET || 'hazop-pdfs';
// La clave debe ser la SECRETA (sb_secret_… o la JWT "service_role"); la publishable/anon no puede usar un bucket privado
function serviceKey() {
  const k = String(process.env.SUPABASE_SERVICE_KEY || '').trim();
  let role = '';
  try { role = JSON.parse(Buffer.from(k.split('.')[1], 'base64url').toString()).role; } catch {}
  if (k.startsWith('sb_publishable_') || role === 'anon') {
    console.error('✘ SUPABASE_SERVICE_KEY es la clave pública (publishable / anon). Use la clave SECRETA:');
    console.error('  Supabase → Project Settings → API Keys → Secret keys (sb_secret_…), o la "service_role" en Legacy API keys.');
    process.exit(1);
  }
  return k;
}
// Acepta la URL aunque se haya copiado con /rest/v1/ al final
const projectUrl = () => String(process.env.SUPABASE_URL || '').trim().replace(/\/(rest|storage|auth)\/v1\/?$/, '').replace(/\/+$/, '');
let client;
const sb = () => (client ??= createClient(projectUrl(), serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } }));
const bucket = () => sb().storage.from(BUCKET);
const fail = (what, error) => { throw new Error(`Supabase Storage (${what}): ${error.message || error}`); };

// Crea el bucket privado si no existe
export async function ensureBucket() {
  const { data, error } = await sb().storage.getBucket(BUCKET);
  if (data) {
    if (data.public) console.warn(`⚠  El bucket "${BUCKET}" es PÚBLICO. Cámbielo a privado en Supabase → Storage.`);
    return;
  }
  const { error: e2 } = await sb().storage.createBucket(BUCKET, { public: false });
  if (e2 && !/already exists/i.test(e2.message)) fail('crear bucket', error?.message ? `${error.message} / ${e2.message}` : e2);
  console.log(`✔ Bucket privado "${BUCKET}" creado en Supabase Storage.`);
}

export async function putPdf(key, buf) {
  const { error } = await bucket().upload(key, buf, { contentType: 'application/pdf', upsert: true });
  if (error) fail('subir ' + key, error);
}

export async function getPdf(key) {
  const { data, error } = await bucket().download(key);
  if (error) {
    if (/not.?found|404/i.test(`${error.message} ${error.statusCode || ''} ${error.status || ''}`)) return null;
    fail('descargar ' + key, error);
  }
  return Buffer.from(await data.arrayBuffer());
}

export async function removePdfs(keys) {
  keys = keys.filter(Boolean);
  if (!keys.length) return;
  const { error } = await bucket().remove(keys);
  if (error) console.error(`No se pudieron borrar del Storage (${keys.join(', ')}):`, error.message);
}
