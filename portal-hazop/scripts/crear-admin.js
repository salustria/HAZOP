// Crea o actualiza una cuenta de administrador.
// Uso:  npm run crear-admin
import readline from 'readline';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const USERS = path.join(DATA, 'users.json');
fs.mkdirSync(DATA, { recursive: true });

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
let muted = false;
// Oculta lo que se escribe en la contraseña (muestra *)
rl._writeToOutput = str => { if (!muted) process.stdout.write(str); else if (!/[\r\n]/.test(str)) process.stdout.write('*'); };
const lines = rl[Symbol.asyncIterator]();
async function ask(q, hidden) {
  process.stdout.write(q);
  muted = !!hidden && process.stdin.isTTY;
  const { value } = await lines.next();
  if (muted) process.stdout.write('\n');
  muted = false;
  return (value || '').trim();
}

const user = (process.argv[2] || await ask('Usuario (ej. jperez): ')).trim().toLowerCase();
const name = (await ask('Nombre completo: ')).trim();
const pass = await ask('Contraseña (mín. 10 caracteres): ', true);
const pass2 = await ask('Repita la contraseña: ', true);
rl.close();
if (!/^[a-z0-9._-]{3,30}$/.test(user)) { console.error('Usuario inválido (3-30 caracteres: letras, números, . _ -)'); process.exit(1); }
if (pass.length < 10) { console.error('La contraseña debe tener al menos 10 caracteres'); process.exit(1); }
if (pass !== pass2) { console.error('Las contraseñas no coinciden'); process.exit(1); }

const users = fs.existsSync(USERS) ? JSON.parse(fs.readFileSync(USERS, 'utf8')) : [];
const hash = await bcrypt.hash(pass, 12);
const i = users.findIndex(u => u.user === user);
if (i >= 0) users[i] = { ...users[i], name, hash }; else users.push({ user, name, hash, created: new Date().toISOString() });
fs.writeFileSync(USERS, JSON.stringify(users, null, 1));
console.log(`✔ Administrador "${user}" ${i >= 0 ? 'actualizado' : 'creado'}.`);
