// Parser de documentos SIF (Funciones Instrumentadas de Seguridad) en PDF.
// Reconoce dos tipos de documento del Proyecto de Modernización de Refinería Talara:
//  - "srs":          Especificación de requisitos (SRS) por SIF — hojas numeradas 3.1 … 8.8
//                    (ej. 02070-FCC-INS-REP-003). Da disparo, acciones, bypass, rearme, P&ID…
//  - "verification": Verificación del diseño conceptual del SIL (exSILentia)
//                    (ej. 02070-FCC-INS-STU-001 / STU-002). Da SIL meta / alcanzado, RRF, PFDavg
//                    (Anexo I) y los elementos de cada SIF (Anexo III).
//  - "reference":    cualquier otro PDF (resumen de SIF, matriz causa-efecto, P&ID…): no se extraen datos,
//                    solo queda disponible para consulta en la pestaña.
// Cada dato guarda la página del PDF de donde se tomó, para verificarlo en el documento.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const clean = t => String(t || '').replace(/\s+/g, ' ').trim();
const na = v => !v || /^(n\/?a|-|no aplica)$/i.test(clean(v)) ? '' : clean(v).replace(/([A-Z])-\s+(\d)/g, '$1-$2');

// Clave común de una SIF entre documentos: "SIF FCC-H-002-A" = "FCC-H-002 A"
// "01. SIF TGL-Z-001-01" = "TGL-Z-001-01"; "TGL-SIF-04" = "SIF TGL-04" = "TGL-04"
export const sifKey = t => clean(String(t || '').replace(/^\d+\.\s*/, '').replace(/^SIF\s+/i, '')).toUpperCase()
  .replace(/\s*-\s*/g, '-').replace(/^([A-Z0-9]+)-SIF-/, '$1-').replace(/(\d)[-\s]?([A-Z])$/, '$1 $2');

async function loadPages(buf) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0, isEvalSupported: false }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { height } = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const raw = tc.items.filter(i => i.str && i.str.trim()).map(i => ({ x: i.transform[4], y: i.transform[5], w: i.width || 0, s: i.str }));
    // Algunos PDF (ej. SRS de TGL) traen cada palabra como un texto aparte: se unen las palabras
    // contiguas de una misma línea (separación ≤ 4 pt) para recuperar frases y celdas completas.
    const items = [];
    for (const it of raw.sort((a, b) => b.y - a.y || a.x - b.x)) {
      const p = items[items.length - 1];
      const gap = p ? it.x - (p.x + p.w) : Infinity;
      if (p && p.w && Math.abs(p.y - it.y) <= 1 && gap >= -1 && gap <= 4) {
        p.s = (p.s.endsWith(' ') || it.s.startsWith(' ') || gap < 0.6 ? p.s + it.s : p.s + ' ' + it.s); p.w = it.x + it.w - p.x;
      } else items.push({ ...it });
    }
    // Líneas: textos a la misma altura (±2.5 pt), de izquierda a derecha
    const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of sorted) {
      const l = lines.find(l => Math.abs(l.y - it.y) <= 2.5);
      if (l) l.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    lines.forEach(l => { l.items.sort((a, b) => a.x - b.x); l.text = l.items.map(i => i.s).join(' | '); });
    pages.push({ n: p, height, items, lines });
    page.cleanup();
  }
  await doc.destroy();
  return pages;
}

const docNumber = pages => {
  for (const pg of pages.slice(0, 12)) for (const l of pg.lines) {
    const m = l.text.replace(/\s*\|\s*/g, ' ').match(/\b(\d{5}-[A-Z0-9]{2,4}-[A-Z]{2,4}-[A-Z]{3}-\d{3}(?:-\d+)?)\b(?:\s*(REV\.?\s*\d+))?/i);
    if (m) return { number: m[1].toUpperCase(), revision: clean(m[2] || '').toUpperCase().replace(/^REV\.?\s*/, 'Rev. ') };
  }
  return { number: '', revision: '' };
};

// ---------------------------------------------------------------- SRS
// Campo según su etiqueta (la numeración del documento puede tener saltos o repeticiones,
// ej. SRS de TGL con dos "3.8"); si la etiqueta no se reconoce se usa el número.
const FIELD_LABELS = [
  ['3.2', /^Servicio/i], ['3.3', /^Enclavamiento/i], ['3.4', /^P&ID/i], ['3.5', /^Elementos iniciadores/i],
  ['3.6', /^Elementos finales/i], ['3.7', /^Diagrama C&E/i], ['3.8', /^Documento de implantaci/i], ['3.9', /^Salvaguardas/i],
  ['3.10', /^SIL requerido/i], ['3.11', /^Comentarios/i], ['3.12', /^Informe HAZOP/i],
  ['5.1', /^Estado seguro/i], ['5.2', /^Valor de disparo/i], ['5.3', /^Modo de demanda/i], ['5.4', /^Modo de protecci/i],
  ['5.5', /^Parada manual/i], ['5.6', /^Bypass mantenimiento/i], ['5.7', /^Bypass arranque/i], ['5.8', /^Rearme/i],
  ['5.10', /^Diagn[oó]sticos/i], ['5.12', /^Requerimientos especiales/i], ['7.1', /^Tipo de PLC/i], ['7.4', /^Fabricante/i],
];
const fieldId = (id, label) => {
  const sec = id.split('.')[0];
  const f = FIELD_LABELS.find(([k, re]) => k.split('.')[0] === sec && re.test(label));
  return f ? f[0] : id;
};

function parseSrs(pages) {
  const sifs = []; let cur = null, group = null;
  for (const pg of pages) {
    const body = pg.items.filter(i => i.y > 70 && i.y < pg.height - 100);
    // Números de campo (col. izquierda), etiquetas (centro) y valores (derecha)
    const nums = body.filter(i => i.x < 110 && /^\d+(\.\d+|[a-z])?$/.test(i.s.trim())).sort((a, b) => b.y - a.y);
    // Inicio de la columna de valores: posición más frecuente del primer texto a la derecha de x=250
    // (FCC ≈ 250; TGL ≈ 306, con etiquetas que pasan de 250, ej. "Acciones para")
    const vxCount = new Map();
    for (const l of pg.lines) { const f = l.items.find(i => i.x >= 250); if (f) { const x = Math.round(f.x); vxCount.set(x, (vxCount.get(x) || 0) + 1); } }
    const vx = Math.max(250, ([...vxCount].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 250) - 3);
    const labels = body.filter(i => i.x >= 110 && i.x < vx);
    const valLines = [];
    for (const it of body.filter(i => i.x >= vx).sort((a, b) => b.y - a.y || a.x - b.x)) {
      const l = valLines.find(l => Math.abs(l.y - it.y) <= 2.5);
      if (l) l.t += ' ' + it.s; else valLines.push({ y: it.y, t: it.s });
    }
    // Cada valor (1 o varias líneas) queda centrado verticalmente en su número de campo
    let j = 0;
    const fields = nums.filter(n => /^\d+\.\d+$/.test(n.s.trim()));
    const vals = new Map();
    fields.forEach((f, fi) => {
      const nextY = fields[fi + 1]?.y ?? -1;
      while (j < valLines.length && valLines[j].y > f.y + 40) j++;          // líneas sueltas por encima (no deberían existir)
      let pick = 0;
      for (let k = 1; j + k - 1 < valLines.length && valLines[j + k - 1].y > nextY + 2; k++) {
        const mid = (valLines[j].y + valLines[j + k - 1].y) / 2;
        if (Math.abs(mid - f.y) <= 4) { pick = k; break; }
      }
      // Valor de una línea algo desalineado de su número (hasta 8 pt): se asigna igual
      if (!pick && j < valLines.length && Math.abs(valLines[j].y - f.y) <= 8 && valLines[j].y > nextY + 2) pick = 1;
      if (pick) { vals.set(f, valLines.slice(j, j + pick).map(v => clean(v.t))); j += pick; }
    });
    // Recorrido en orden de la página
    for (const n of nums) {
      const id = n.s.trim();
      const label = clean(labels.filter(l => Math.abs(l.y - n.y) <= 2.5).map(l => l.s).join(' '));
      if (id === '3.1' && /tag de la sif/i.test(label)) {                // "3.1 | Tag de la SIF | SIF FCC-02": inicio de una hoja
        const tag = clean((vals.get(n) || []).join(' '));
        if (tag) { cur = { key: sifKey(tag), name: tag, srsPage: pg.n, sensors: [], finals: [], raw: {} }; sifs.push(cur); group = null; }
        continue;
      }
      if (!cur) continue;
      if (/^[68][a-z]$/.test(id)) {                                      // "8a | ELEMENTOS FINALES, GRUPO 1 En configuración 2oo2 con GRUPO 2"
        group = { kind: id[0] === '6' ? 'sensors' : 'finals', note: clean(label.replace(/^ELEMENTOS (INICIADORES|FINALES),?\s*/i, '')) };
        continue;
      }
      if (!/^\d+\.\d+$/.test(id)) continue;
      const v = vals.get(n) || [];
      const [sec] = id.split('.');
      if (sec === '6' || sec === '8') {
        const kind = sec === '6' ? 'sensors' : 'finals';
        if (!group || group.kind !== kind) group = { kind, note: '' };
        const list = cur[kind];
        if (id.endsWith('.1')) list.push({ group: group.note, page: pg.n });
        const el = list[list.length - 1]; if (!el) continue;
        const k = { '1': 'tag', '2': 'type', '3': 'voting', '4': 'action', '8': 'special' }[id.split('.')[1]];
        if (k) el[k] = na(v.join(' '));
      } else cur.raw[fieldId(id, label)] = v;
    }
  }
  return sifs.map(s => {
    const r = k => na((s.raw[k] || []).join(' '));
    const lines = k => (s.raw[k] || []).map(na).filter(Boolean);
    const yesTag = v => { const m = clean(v).match(/^(s[ií]|no)(?=[\s/]|$)\s*\/?\s*(.*)$/i); return m ? { yes: /^s/i.test(m[1]), tag: na(m[2]) } : { yes: !!na(v), tag: na(v) }; };
    const sil = r('3.10');
    return {
      key: s.key, name: s.name, srsPage: s.srsPage,
      service: r('3.2'), interlock: r('3.3'), pids: lines('3.4'), initiators: lines('3.5'), actions: lines('3.6'),
      ceDoc: r('3.7'), logicDoc: r('3.8'), safeguards: lines('3.9'),
      silSrs: /sil/i.test(sil) ? clean(sil.replace(/[“”"]/g, '')).replace(/^SIL\s*/i, '') : '', silSrsRaw: sil,
      comments: r('3.11'), hazopRef: r('3.12'),
      safeState: r('5.1'), tripValue: r('5.2'), demandMode: r('5.3'), protectionMode: r('5.4'),
      manualStop: yesTag(r('5.5') || 'No'), bypassMaint: yesTag(r('5.6') || 'No'), bypassStartup: yesTag(r('5.7') || 'No'), reset: yesTag(r('5.8') || 'No'),
      diagnostics: r('5.10'), special: r('5.12'), logicSolver: [r('7.4'), r('7.1')].filter(Boolean).join(' · '),
      sensors: s.sensors.filter(x => x.tag), finals: s.finals.filter(x => x.tag),
    };
  });
}

// ---------------------------------------------------------- Verificación SIL
const num = v => { const n = parseFloat(String(v || '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
function parseVerification(pages) {
  const out = new Map();
  for (const pg of pages) {
    const T = pg.lines.map(l => l.text);
    if (!T.some(t => /^SIF Tag \|/.test(t)) || !T.some(t => /^RRF Alcanzado \|/.test(t)) || !T.some(t => /^SIL Meta \|/.test(t))) continue;
    const get = re => { const l = T.find(t => re.test(t)); return l ? clean(l.split(' | ').slice(1).join(' ')) : ''; };
    const key = sifKey(get(/^SIF Tag \|/));
    if (!key || out.has(key)) continue;                                   // la primera aparición es la del Anexo I
    const di = T.findIndex(t => /^Descripci[oó]n \|/.test(t)), fi = T.findIndex(t => /^Fecha del An[aá]lisis/.test(t));
    const desc = di >= 0 ? clean([T[di].split(' | ').slice(1).join(' '), ...T.slice(di + 1, fi > di ? fi : di + 4)].join(' ').replace(/\s*\|\s*/g, ' ')) : '';
    const sub = re => { const l = T.find(t => re.test(t)); const p = l ? l.split(' | ').map(clean) : []; return p.length >= 4 ? { pfd: p[1], mttfs: p[2], sil: p[3] } : null; };
    // "Unidad | Paquete del lavador de gas húmedo FCC-SB-" + "001" (el valor puede seguir en la línea siguiente)
    const ui = T.findIndex(t => /^Unidad \|/.test(t));
    const unitL = ui < 0 ? '' : clean(T[ui].split(' | ').slice(1).join(' ') + (T[ui + 1] && !T[ui + 1].includes(' | ') && /^[A-Z0-9]{1,6}$/.test(T[ui + 1].trim()) ? T[ui + 1].trim() : ''));
    out.set(key, {
      key, page: pg.n, description: desc.replace(/([A-Z0-9])- ([A-Z0-9])/g, '$1-$2'),
      system: unitL, systemTag: (unitL.match(/\b[A-Z0-9]{2,4}-[A-Z]{1,4}-\d{3}\b/) || [])[0] || '',
      silTarget: get(/^SIL Meta \|/), rrfTarget: num(get(/^RRF Meta \|/)), silAchieved: get(/^SIL Alcanzado \|/),
      pfd: get(/^PFDavg \|/), rrfAchieved: num(get(/^RRF Alcanzado \|/)), mttfs: get(/^MTTFS/),
      parts: { sensor: sub(/^Elemento Sensor \|/), logic: sub(/^Procesador L[oó]gica \|/), final: sub(/^Elemento Final \|/) },
    });
  }
  // Anexo III: elementos iniciadores y finales de cada SIF (cuando el encabezado viene en una sola fila)
  for (const pg of pages) {
    const T = pg.lines.map(l => l.text);
    T.forEach((t, i) => {
      if (!/^TABLA III\./.test(t)) return;
      const key = sifKey(T[i + 1] || ''); const v = out.get(key); if (!v || v.elements) return;
      for (let k = i + 2; k < Math.min(T.length - 1, i + 8); k++) {
        const h = T[k];
        if (/Elemento Iniciador \(/.test(h) && /Elemento Final \(/.test(h)) {
          const hp = h.split(' | '), vp = T[k + 1].split(' | ');
          if (hp.length !== 2 || vp.length !== 2) break;
          const vote = s => (s.match(/\(([^)]+)\)/) || [])[1] || '';
          const iniFirst = /Iniciador/.test(hp[0]);
          const [ih, fh] = iniFirst ? hp : [hp[1], hp[0]], [iv, fv] = iniFirst ? vp : [vp[1], vp[0]];
          const tg = x => clean(x).replace(/([A-Z])-\s+(\d)/g, '$1-$2');
          v.elements = { sensors: [{ tag: tg(iv), voting: vote(ih) }], finals: [{ tag: tg(fv), voting: vote(fh) }], page: pg.n };
          break;
        }
      }
    });
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- entrada
export async function parseSifPdf(buf) {
  const pages = await loadPages(buf);
  const head = pages.slice(0, 20).flatMap(p => p.lines.map(l => l.text)).join('\n');
  let title = clean((pages.slice(0, 3).flatMap(p => p.lines.map(l => l.text)).find(t => /VERIFICACI[OÓ]N|SIF|SIL|REQUISITOS/i.test(t) && t.length > 20 && !/\.{4,}/.test(t)) || '').replace(/\s*\|\s*/g, ' '));
  const { number, revision } = docNumber(pages);
  const warnings = [];
  let kind = '', sifs = [];
  if (/DATOS GENERALES DE LA SIF/i.test(head) || pages.some(p => p.lines.some(l => /^3\.1 \| Tag de la SIF/.test(l.text)))) {
    kind = 'srs'; sifs = parseSrs(pages);
    if (!title || /^\d/.test(title) || !/REQUISITOS|SRS|ESPECIFICACI/i.test(title)) title = 'Especificación de requisitos de seguridad (SRS) de las SIF';
    sifs.filter(s => !s.sensors.length || !s.actions.length).forEach(s => warnings.push(`${s.name}: no se identificaron ${!s.sensors.length ? 'elementos iniciadores' : 'acciones'} (pág. ${s.srsPage}).`));
  } else if (pages.some(p => p.lines.some(l => /^RRF Alcanzado \|/.test(l.text)))) {
    kind = 'verification'; sifs = parseVerification(pages);
    if (!title) title = 'Verificación del diseño conceptual del SIL';
  } else {                                                           // otro PDF (resumen, matriz C&E, P&ID…): solo para consulta
    kind = 'reference';
  }
  if (kind !== 'reference' && !sifs.length) throw new Error('No se encontró ninguna SIF en el documento.');
  return { kind, number, revision, title: title.slice(0, 200), pages: pages.length, sifs, warnings };
}

// ------------------------------------------------------- unión de documentos
// docs: [{ id, kind, number, sifs }]. Devuelve la lista de SIF con los datos de cada fuente y sus páginas.
const SILN = v => { const m = String(v || '').match(/\b([1-4])\b/); return m ? +m[1] : null; };
export function mergeSifDocs(docs) {
  const map = new Map();
  const get = key => map.get(key) || map.set(key, { key, src: [] }).get(key);
  for (const d of docs.filter(d => d.kind === 'srs')) for (const s of d.sifs) {
    const m = get(s.key); Object.assign(m, s, { srs: { doc: d.id, page: s.srsPage } }); delete m.srsPage;
  }
  for (const d of docs.filter(d => d.kind === 'verification')) for (const v of d.sifs) {
    const m = get(v.key);
    m.ver = { doc: d.id, page: v.page, silTarget: v.silTarget, rrfTarget: v.rrfTarget, silAchieved: v.silAchieved, rrfAchieved: v.rrfAchieved, pfd: v.pfd, mttfs: v.mttfs, parts: v.parts };
    m.description = v.description || m.description;
    m.name = m.name || `SIF ${v.key}`;
    if (!m.service && v.systemTag) m.service = v.systemTag;
    if (!m.interlock) { const i = v.description.match(/\b(?:[A-Z0-9]{2,4}-)?IS-\d{3}\b/); if (i) m.interlock = i[0]; }
    if (!m.sensors?.length && v.elements) { m.sensors = v.elements.sensors; m.finals = v.elements.finals; m.elementsPage = { doc: d.id, page: v.elements.page }; }
    // Sin tabla de elementos: iniciadores y elementos finales se toman de la descripción
    // ("activado por FCC-VSHH-70101/70102 X/Y (1oo2) parando el compresor FCC-FA-001 … cerrando la válvula FCC-XV-70116")
    if (!m.sensors?.length) {
      const desc = v.description.replace(/\(\s*localizad[oa]s? en [^)]*\)/gi, ' ');
      const TAG = /\b(?:[A-Z0-9]{2,4}-)?[A-Z]{1,5}(?:\/[A-Z]{2,4})?-\d{3,5}(?:\/\d{3,5})*(?:\s?[A-D](?:\/[A-D])*\b|\s?X\s?[&/]\s?Y)?/g;
      const VERB = /\b(?:causando|parando|abriendo|cerrando|(?:que|y) (?:paran?|cierran?|abren?))\b/i;
      const parts = desc.split(VERB);
      const after = desc.match(/activad[oa] por (.*)/i)?.[1] || '';
      const ini = (after.split(VERB)[0] || '').match(TAG) || [];
      const vote = (parts[0].match(/\((\d+oo\d+)\)/) || [])[1] || '';
      if (ini.length) m.sensors = ini.map(tag => ({ tag: clean(tag), voting: vote, fromDescription: true }));
      if (!m.finals?.length) { const fin = parts.slice(1).join(' ').match(TAG) || []; if (fin.length) m.finals = fin.map(tag => ({ tag: clean(tag), fromDescription: true })); }
    }
  }
  return [...map.values()].map(m => {
    const req = SILN(m.ver?.silTarget) ?? SILN(m.silSrs);
    return { ...m, sensors: m.sensors || [], finals: m.finals || [], actions: m.actions || [], initiators: m.initiators || [], safeguards: m.safeguards || [], pids: m.pids || [],
      silReq: req, silAchieved: SILN(m.ver?.silAchieved), silSrsDiffers: !!(m.silSrs && m.ver && SILN(m.silSrs) !== SILN(m.ver.silTarget)),
      noSil: !req && !m.ver };
  }).sort((a, b) => a.key.localeCompare(b.key, 'es', { numeric: true }));
}
