// Traducción del contenido de los estudios (inglés → español) con el traductor integrado de Chrome
// (Translator API, Chrome 138+ de escritorio). Se ejecuta en el propio equipo: el texto no sale del navegador.
// Las traducciones se guardan en localStorage para que las siguientes visitas sean instantáneas.
import { lang } from './i18n.js';

const SRC = 'en', DST = 'es';
const KEY = 'ctr-cache-v1:' + SRC + '-' + DST;
const PREF = 'ctr-on';
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

const cache = new Map(Object.entries((() => { try { return JSON.parse(ls.get(KEY) || '{}'); } catch { return {}; } })()));
let saveTmr = null;
const save = () => { clearTimeout(saveTmr); saveTmr = setTimeout(() => ls.set(KEY, JSON.stringify(Object.fromEntries(cache))), 800); };

// Solo aplica cuando la interfaz está en español (el contenido de los estudios está en inglés)
export const applies = lang === DST;
let on = applies && ls.get(PREF) === '1';
export const isOn = () => on;
export function setOn(v) { on = !!v && applies; ls.set(PREF, on ? '1' : '0'); }

// Texto traducido si está activado y disponible; si no, el original
export const tx = s => (on && s && cache.get(s)) || s;
// Frases que vale la pena traducir (no solo tags/códigos como "LAH-0203 A" o "FC-0303")
const worth = s => !!s && /[a-z]{3,}/.test(s) && !cache.has(s);

// Estado del traductor del navegador: unsupported | unavailable | downloadable | downloading | available
export async function status() {
  if (!applies) return 'unsupported';
  if (!('Translator' in self)) return 'unsupported';
  try { return await self.Translator.availability({ sourceLanguage: SRC, targetLanguage: DST }); } catch { return 'unavailable'; }
}

let translator = null, creating = null;
async function getTranslator(onDownload) {
  if (translator) return translator;
  if (!creating) creating = self.Translator.create({
    sourceLanguage: SRC, targetLanguage: DST,
    monitor(m) { m.addEventListener('downloadprogress', e => onDownload?.(e.loaded)); },
  }).then(t => (translator = t)).finally(() => { creating = null; });
  return creating;
}

let job = null;
// Traduce las frases pendientes. onProgress(hechas, total, fase) · onBatch() para refrescar la vista.
// Debe llamarse desde un clic la primera vez (Chrome exige interacción para descargar el modelo).
export function translateAll(strings, { onProgress, onBatch } = {}) {
  if (job) return job;
  const todo = [...new Set(strings.map(s => (s || '').trim()).filter(Boolean))].filter(worth);
  job = (async () => {
    const tr = await getTranslator(p => onProgress?.(p, 1, 'download'));
    let done = 0, last = Date.now();
    onProgress?.(0, todo.length, 'translate');
    const N = 4; let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const s = todo[i++];
        try { const r = await tr.translate(s); if (r) cache.set(s, r); } catch { /* se deja el original */ }
        done++; onProgress?.(done, todo.length, 'translate');
        if (Date.now() - last > 2500) { last = Date.now(); save(); onBatch?.(); }
      }
    };
    await Promise.all(Array.from({ length: N }, worker));
    save(); onBatch?.();
    return todo.length;
  })().finally(() => { job = null; });
  return job;
}
export const pending = strings => strings.filter(s => worth((s || '').trim())).length;
