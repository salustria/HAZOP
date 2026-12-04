// Parser de hojas HAZOP/SIL exportadas por PHAWorks (Primatech) en PDF.
// Lee la posición de cada texto en la página y lo asigna a su columna
// (Causa, Consecuencia, Salvaguarda, etc.) para reconstruir los escenarios.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

// Columnas: nombre, encabezado que las identifica y distancia (pt) entre el
// inicio del encabezado y el borde izquierdo real de la columna.
// Calibrado con el formato PHAWorks usado en Refinería Talara.
const COLS = [
  { n: 'gw', h: 'GUIDEWORD', d: 0, def: 0, also: ['GW'] },
  { n: 'dev', h: 'DEVIATION', d: 6, def: 66 },
  { n: 'cause', h: 'CAUSES', d: 19, def: 123 },
  { n: 'a1', h: 'A1', d: 8, def: 196 },
  { n: 'cons', h: 'CONSEQUENCES', d: 7, def: 222 },
  { n: 'cat', h: 'CAT', d: 5, def: 310 },
  { n: 'sev', h: 'SEVERITY', d: 2, def: 337, also: ['SEV'] },
  { n: 'sg', h: 'SAFEGUARDS', d: 6, def: 355 },
  { n: 'a2', h: 'A2', d: 4, def: 427 },
  { n: 'lik', h: 'LIKELIHOOD', d: 2, def: 444, also: ['LH'] },
  { n: 'risk', h: 'RISK', d: 6, def: 500 },
  { n: 'rec', h: 'REF#', d: 4, def: 528, alt: ['RECOMENDATIONS', 'RECOMMENDATIONS'] },
  // Columnas opcionales (formato ALTRAN, ej. TGL): se leen solo para que su texto no se mezcle con las recomendaciones
  { n: 'act', h: 'ACTION RESP.', opt: true },
  { n: 'close', h: 'CLOSING DATE', opt: true },
  { n: 'notes', h: 'NOTES', d: 14, def: 748 },
];
const CAT_CODES = ['SAF', 'ECO', 'ENV', 'LOC', 'REP'];
const CONT = /\(\s*c\s*o\s*n\s*t\s*\.?\s*\)?|\(\s*cont\.?\s*$/g;
const isCont = t => /\(\s*c\s*o\s*n\s*t/.test(t);

const clean = t => (t || '').replace(/\s+/g, ' ').trim().replace(/([A-Z0-9])- ([A-Z0-9])/g, '$1-$2').replace(/\b([A-Z]{2,5}) -(\d{3,})/g, '$1-$2');
const dropDots = t => t.replace(/\.\.\.$/, '').trim();

function merge(oldT, newT) {
  const nw = clean(newT.replace(CONT, '')).replace(/^\.+/, '').trim();
  const old = dropDots(oldT);
  if (nw.length >= old.length && nw.slice(0, 15) === old.slice(0, 15)) return nw;
  if (old.endsWith(nw)) return old;
  return clean(old + ' ' + nw);
}

function paragraphs(items, gap = 13.5) {
  const out = []; let last = null;
  for (const [top, txt] of items) {
    if (out.length && last !== null && top - last < gap) out[out.length - 1][1] += ' ' + txt;
    else out.push([top, txt]);
    last = top;
  }
  return out;
}

async function pageLines(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const t = pdfjs.Util.transform(vp.transform, it.transform);
    items.push({ x: t[4], y: t[5], s: it.str });
  }
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of items) {
    const l = lines[lines.length - 1];
    if (l && Math.abs(l.y - it.y) < 2.5) l.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  for (const l of lines) { l.items.sort((a, b) => a.x - b.x); l.text = clean(l.items.map(i => i.s).join(' ')); }
  return lines;
}

const isHdr = (s, h) => s === h || s.startsWith(h + ' ') || (h === 'REF#' && s.startsWith('REF#'));
function headerPos(hdrLine) {
  const found = {};
  for (const it of hdrLine.items) {
    const s = it.s.trim();
    for (const c of COLS) if (isHdr(s, c.h) || (c.also || []).some(h => isHdr(s, h))) found[c.n] = it.x;
  }
  // Sin columna REF# (otros formatos): las recomendaciones empiezan en RECOMMENDATIONS
  if (found.rec === undefined) for (const it of hdrLine.items) {
    const c = COLS.find(c => c.alt); if (c.alt.some(h => isHdr(it.s.trim(), h))) found.rec = it.x;
  }
  return found;
}
const hdrKey = hdrLine => hdrLine.items.map(i => `${Math.round(i.x)}:${i.s.trim()}`).join('|');

// Formato calibrado (Talara FCC, con columna REF#): desplazamientos fijos por encabezado.
function boundaries(hdrLine, hist) {
  const found = headerPos(hdrLine);
  if (!hdrLine.items.some(i => i.s.trim().startsWith('REF#')) && hist) return dataBoundaries(found, hist);
  // Desplazamiento promedio respecto al formato calibrado (si el formato varía)
  const shifts = COLS.filter(c => !c.opt && found[c.n] !== undefined && c.n !== 'gw').map(c => found[c.n] - c.d - c.def);
  const shift = shifts.length ? shifts.sort((a, b) => a - b)[Math.floor(shifts.length / 2)] : 0;
  return COLS.filter(c => !c.opt).map(c => ({ n: c.n, x: found[c.n] !== undefined && c.n !== 'gw' ? found[c.n] - c.d : c.def + shift }));
}
// Otros formatos (ej. HTF, encabezados centrados): el borde izquierdo de cada columna
// es la posición x más frecuente de inicio de texto entre la columna anterior y su
// encabezado (el texto de las celdas está alineado a la izquierda).
function dataBoundaries(found, hist) {
  let prev = -Infinity; const out = [];
  for (const c of COLS) {
    if (found[c.n] === undefined) continue;
    const h = found[c.n]; let best = null, bn = 2;
    for (const [x, n] of hist) if (x > prev + 4 && x <= h + 3 && (n > bn || (n === bn && best !== null && x < best))) { best = x; bn = n; }
    const x = best !== null ? best - 1 : h;
    out.push({ n: c.n, x: c.n === 'gw' ? 0 : x }); prev = x;
  }
  return out;
}
function colOf(bounds, x) {
  let col = null;
  for (const b of bounds) if (x >= b.x - 0.5) col = b.n;
  return col;
}

export async function parsePhaworks(buffer, onProgress) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), verbosity: 0, isEvalSupported: false }).promise;
  const nodes = new Map();
  const scenarios = [];
  const warnings = [];
  const meta = { title: '', company: '', facility: '', revision: '', pages: doc.numPages };
  const cur = { node: null, param: null, gw: null, dev: null };
  let lastCause = null, lastCons = null, worksheetPages = 0;

  // 1.ª pasada: páginas de hojas de trabajo, bloques Nodo/Parámetro y su encabezado.
  // Se reconocen por "Node: (n)" + fila de encabezados (GUIDEWORD … CAUSES), sin
  // depender del título (PHAWorks lo personaliza: "WORKSHEETS", "ESTUDIO HAZOP/SIL…").
  const pages = []; const hists = new Map();
  for (let pn = 1; pn <= doc.numPages; pn++) {
    if (onProgress && pn % 25 === 0) onProgress(pn, doc.numPages);
    const page = await doc.getPage(pn);
    const lines = await pageLines(page);
    page.cleanup();
    if (!lines.length) continue;
    const first = lines[0].text;
    if (/Index\s*$/i.test(first)) continue;
    const full = lines.map(l => l.text).join('\n');
    if (!meta.company) { const m = full.match(/(?:Company|Compañía):\s*(.+?)(?:\s+(?:Page|Página):|\s+\d+ of|\n)/); if (m) meta.company = m[1].trim(); }
    if (!meta.facility) { const m = full.match(/(?:Facility|Instalación):\s*(\S+)/); if (m) meta.facility = m[1]; }
    if (!lines.some(l => /^Node:\s*\(\d+\)/.test(l.text)) || !lines.some(l => /GUIDEWORD|^GW\b/.test(l.text) && /CAUSES/.test(l.text))) continue;
    const pm = full.match(/(?:Page|Página):\s*(\d+)\s*of/) || full.match(/(\d+)\s*of\s*\d+\s*(?:Page|Página):/);
    if (!pm) continue;
    const pageNo = +pm[1];
    worksheetPages++;
    if (!meta.title) meta.title = first.replace(/\s+/g, ' ');
    if (!meta.revision) { const m = full.match(/Revision:\s*(\([\d.]+\)\s*\S+)/); if (m) meta.revision = m[1]; }

    const footer = lines.find(l => l.text.startsWith('PHAWorks'));
    const footerY = footer ? footer.y : 1e9;
    const blocks = [];
    lines.forEach((l, i) => { const m = l.text.match(/^Node:\s*\((\d+)\)\s*(.*?)(?:\s+Intention:.*)?$/); if (m) blocks.push({ i, node: +m[1], name: m[2].trim() }); });

    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      b.endY = footerY;
      if (bi + 1 < blocks.length) {
        let k = blocks[bi + 1].i;
        while (k > b.i && !/^(HAZOP|WORKSHEETS|Session:|Company:|Compañía:)/.test(lines[k].text)) k--;
        b.endY = lines[k].y - 1;
      }
      b.drawings = []; b.param = null; b.hdr = null;
      for (let j = b.i + 1; j < lines.length; j++) {
        const t = lines[j].text;
        if (t.startsWith('Drawings:')) b.drawings.push(t.replace('Drawings:', '').trim());
        else if (t.startsWith('Parameter:')) b.param = t.replace('Parameter:', '').trim();
        else if (/^\d{4,}-/.test(t) && !b.hdr) b.drawings.push(t);
        else if (/CAUSES/.test(t)) { b.hdr = lines[j]; break; }
      }
      if (!b.hdr) continue;
      // Histograma de inicios de texto por formato de encabezado
      const key = hdrKey(b.hdr);
      if (!hists.has(key)) hists.set(key, new Map());
      const hist = hists.get(key);
      for (const l of lines) if (l.y > b.hdr.y + 4 && l.y < b.endY) for (const it of l.items) { const x = Math.round(it.x); hist.set(x, (hist.get(x) || 0) + 1); }
    }
    pages.push({ lines, pageNo, blocks });
  }

  // 2.ª pasada: asignación de textos a columnas y reconstrucción de escenarios.
  for (const { lines, pageNo, blocks } of pages) {
    for (const b of blocks) {
      const { endY, drawings, param, hdr } = b;
      if (!hdr) { warnings.push(`Pág. ${pageNo}: no se encontró el encabezado de columnas del nodo ${b.node}.`); continue; }
      const bounds = boundaries(hdr, hists.get(hdrKey(hdr)));
      if (!nodes.has(b.node)) nodes.set(b.node, { id: b.node, name: b.name, drawings: [], pages: [] });
      const nd = nodes.get(b.node);
      drawings.forEach(d => { if (!nd.drawings.includes(d)) nd.drawings.push(d); });
      if (!nd.pages.includes(pageNo)) nd.pages.push(pageNo);
      if (cur.node !== b.node || cur.param !== param) { Object.assign(cur, { node: b.node, param, gw: null, dev: null }); lastCause = null; lastCons = null; }

      const cols = Object.fromEntries(COLS.map(c => [c.n, []]));
      for (const l of lines) {
        if (l.y <= hdr.y + 4 || l.y >= endY) continue;
        if (l.y < hdr.y + 9 && l.items.every(i => i.x > 600)) continue;
        const per = {};
        for (const it of l.items) { const c = colOf(bounds, it.x); if (c) (per[c] = per[c] || []).push(it.s.trim()); }
        for (const [c, ws] of Object.entries(per)) cols[c].push([l.y, ws.join(' ')]);
      }
      const gws = paragraphs(cols.gw), devs = paragraphs(cols.dev);
      const at = (arr, y) => { let g = null; for (const [t, s] of arr) if (t <= y + 2) g = s; return g; };
      const tokAt = (c, y, tol = 3) => { const f = cols[c].find(([t]) => Math.abs(t - y) < tol); return f ? f[1] : null; };
      const causes = paragraphs(cols.cause), conss = paragraphs(cols.cons), sgs = paragraphs(cols.sg);
      const notes = paragraphs(cols.notes), recs = paragraphs(cols.rec);

      const pageCauses = [];
      causes.forEach(([y, text], ci) => {
        const a1 = tokAt('a1', y);
        let g = clean((at(gws, y) || '').replace(CONT, '')), d = clean((at(devs, y) || '').replace(CONT, ''));
        if (g) cur.gw = g;
        if (d && !d.startsWith('...')) cur.dev = d;
        if (lastCause && isCont(text)) { lastCause.cause = merge(lastCause.cause, text); pageCauses.push([y, lastCause]); return; }
        if (lastCause && (text.startsWith('...') || (a1 === null && ci === 0 && !(conss.length && Math.abs(conss[0][0] - y) < 3)))) {
          lastCause.cause = clean(dropDots(lastCause.cause) + ' ' + text.replace(/^\.+/, ''));
          pageCauses.push([y, lastCause]); return;
        }
        const sc = { node: b.node, param, gw: cur.gw, dev: cur.dev, cause: clean(text), a1, cons: [], notes: '', recs: '', page: pageNo };
        scenarios.push(sc); pageCauses.push([y, sc]); lastCause = sc;
      });
      const causeAt = y => { let c = null; for (const [t, sc] of pageCauses) if (t <= y + 2) c = sc; return c || lastCause; };

      const pageCons = [];
      conss.forEach(([y, text], k) => {
        const sc = causeAt(y); if (!sc) return;
        const nextY = k + 1 < conss.length ? conss[k + 1][0] : 1e9;
        let cat = cols.cat.filter(([t]) => t > y - 3 && t < nextY - 3).map(([, s]) => s).join(' ');
        cat = cat.replace(CONT, '').replace(/[./]/g, ' ');
        cat = [...new Set(cat.split(/\s+/).filter(x => CAT_CODES.includes(x)))].join(' / ') || null;
        const sev = tokAt('sev', y), lik = tokAt('lik', y), risk = tokAt('risk', y);
        const beforeCause = !pageCauses.length || y < pageCauses[0][0] - 2;
        if (lastCons && isCont(text)) { lastCons.text = merge(lastCons.text, text); pageCons.push([y, lastCons]); return; }
        if (lastCons && (text.startsWith('...') || (k === 0 && beforeCause && !cat))) {
          lastCons.text = clean(dropDots(lastCons.text) + ' ' + text.replace(/^\.+/, '')); pageCons.push([y, lastCons]); return;
        }
        const co = { text: clean(text), cat, sev, lik, risk, sg: [] };
        sc.cons.push(co); pageCons.push([y, co]); lastCons = co;
      });
      const consAt = y => { let c = null; for (const [t, co] of pageCons) if (t <= y + 2) c = co; return c || lastCons; };

      sgs.forEach(([y, text], k) => {
        const co = consAt(y); if (!co) return;
        const a2 = tokAt('a2', y);
        if (co.sg.length && isCont(text)) {
          const same = co.sg.find(g => g.text.slice(0, 12) === clean(text).slice(0, 12));
          if (same) same.text = merge(same.text, text);
          return;
        }
        if (co.sg.length && (text.startsWith('...') || (k === 0 && a2 === null && (!pageCons.length || y < pageCons[0][0] - 2)))) {
          const g = co.sg[co.sg.length - 1]; g.text = clean(dropDots(g.text) + ' ' + text.replace(/^\.+/, '')); return;
        }
        co.sg.push({ text: clean(text), a2 });
      });
      for (const [y, t0] of notes) {
        const sc = causeAt(y); if (!sc) continue;
        const text = t0.replace(CONT, '');
        if (text.startsWith('...') || !sc.notes || sc.notes.slice(0, 15) !== clean(text).slice(0, 15))
          sc.notes = clean(dropDots(sc.notes) + ' ' + text.replace(/^\.+/, ''));
      }
      for (const [y, text] of recs) { const sc = causeAt(y); if (sc) sc.recs = clean(sc.recs + ' ' + text.replace(CONT, '')); }
    }
  }
  if (!worksheetPages) throw new Error('El PDF no contiene hojas de trabajo PHAWorks reconocibles (se buscan páginas con "Node: (n)" y la fila de encabezados "GUIDEWORD/GW … CAUSES").');
  return postprocess({ meta, nodes: [...nodes.values()].sort((a, b) => a.id - b.id), scenarios, warnings, worksheetPages });
}

// ---------- Post-proceso: normalización, reparación de palabras y tags ----------
const GW = [['Differe', 'Different than'], ['Invers', 'Inverse'], ['Inver', 'Inverse'], ['...se', 'Inverse'], ['Misdire', 'Misdirected'],
  ['Loss', 'Loss of'], ['Part', 'Part of'], ['More', 'More'], ['Less', 'Less'], ['As well', 'As well as'], ['Other', 'Other than'], ['No', 'No']];
const EXTRA = new Set(['requirements', 'temperature', 'consequences', 'economical', 'operational', 'installed', 'considered', 'according',
  'recommendation', 'contamination', 'instrumentation', 'composition', 'scenario', 'situation']);
const FULL_SERVICE = 'Loss of Service (Power supply, steam, instrument air, cooling water, blanketing gas, etcetera)';
// Equipos: PREFIJO-TIPO-NNN (ej. FCC-D-112, RG1-K-001 A/B). Se excluyen interlocks (IS) y planos.
const EQ = /\b((?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,4}-(?!IS-)[A-Z]{1,3}-\d{3}(?:\s?[A-D](?:\/[A-D])+)?)\b/g;
const INS = /\b((?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,4}-[A-Z]{2,5}-\d{5}(?:\s?[A-D]\b)?)/g;
// Interlocks/SIF: con prefijo de unidad (FCC-IS-001) o sin él (IS-03, formato HTF).
const SIF = /(?<![A-Z0-9]-)\b((?:(?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,4}-)?IS-\d{2,3})\b/g;
const baseTag = t => t.replace(/\s?[A-D](\/[A-D])+$/, '').trim();

function postprocess(d) {
  const S = d.scenarios;
  const vocab = new Map();
  const add = t => (t.match(/[A-Za-z]+/g) || []).forEach(w => vocab.set(w.toLowerCase(), (vocab.get(w.toLowerCase()) || 0) + 1));
  S.forEach(s => { add(s.cause); add(s.notes); s.cons.forEach(c => { add(c.text); c.sg.forEach(g => add(g.text)); }); });
  const fix = t => {
    if (!t) return t;
    const tk = t.split(' '), out = [];
    for (let i = 0; i < tk.length; i++) {
      const a = tk[i], b = tk[i + 1];
      const mb = b && b.match(/^([a-z]+)([.,;:)]*)$/);
      if (/^[A-Za-z]+$/.test(a) && mb) {
        const j = (a + mb[1]).toLowerCase();
        if (EXTRA.has(j) || (vocab.get(j) && (!vocab.get(a.toLowerCase()) || !vocab.get(mb[1])))) { out.push(a + b); i++; continue; }
      }
      out.push(a);
    }
    return out.join(' ');
  };
  const eqIndex = new Map();
  S.forEach((s, i) => {
    const g = s.gw || ''; const hit = GW.find(([k]) => g.startsWith(k)); if (hit) s.gw = hit[1];
    const dv = s.dev || '';
    const m = dv.match(/Part of Contaminatio(\S+?)\.? n$/);
    if (m) {
      s.dev = 'Part of Contamination';
      if (s.cause.startsWith('Tube rupture in') && !/[A-Z0-9]{2,4}-[A-Z]{1,3}-\d{3}/.test(s.cause)) s.cause = s.cause.replace('Tube rupture in', 'Tube rupture in ' + m[1]);
    } else if ((dv.startsWith('Loss of Service') || dv.startsWith('...')) && /Service|etcetera|instrument air/.test(dv)) s.dev = FULL_SERVICE;
    s.dev = clean(s.dev);
    s.cause = fix(s.cause); s.notes = fix(s.notes);
    s.cons.forEach(c => { c.text = fix(c.text); c.sg.forEach(x => x.text = fix(x.text)); });
    const blob = [s.cause, ...s.cons.map(c => c.text), ...s.cons.flatMap(c => c.sg.map(x => x.text)), s.notes].join(' ');
    s.eq = [...new Set([...blob.matchAll(EQ)].map(x => x[1].replace(/\s?([A-D](?:\/[A-D])+)$/, ' $1')))].filter(t => !/^\d+-/.test(t)).sort();
    s.ins = [...new Set([...blob.matchAll(INS)].map(x => x[1].trim()))].sort();
    s.sif = [...new Set([...blob.matchAll(SIF)].map(x => x[1]))].sort();
    s.id = i;
    for (const t of s.eq) {
      const b = baseTag(t);
      if (!eqIndex.has(b)) eqIndex.set(b, { nodes: new Set(), n: 0 });
      const e = eqIndex.get(b); e.nodes.add(s.node); e.n++;
    }
  });
  d.nodes.forEach(n => { n.eq = [...new Set([...n.name.matchAll(EQ)].map(x => baseTag(x[1])))].sort(); });
  d.equipment = Object.fromEntries([...eqIndex.entries()].sort().map(([k, v]) => [k, { nodes: [...v.nodes].sort((a, b) => a - b), n: v.n }]));
  const cons = S.flatMap(s => s.cons);
  d.stats = {
    nodes: d.nodes.length, causes: S.length, consequences: cons.length,
    safeguards: cons.reduce((a, c) => a + c.sg.length, 0),
    // causas con riesgo crítico 1–2 (crítico = menor nivel entre sus consecuencias; 1 = mayor riesgo)
    high: S.filter(s => { const rs = s.cons.map(c => +c.risk).filter(r => r >= 1 && r <= 5); return rs.length && Math.min(...rs) <= 2; }).length,
    sif: new Set(S.flatMap(s => s.sif)).size, equipment: Object.keys(d.equipment).length,
    worksheetPages: d.worksheetPages,
  };
  if (d.stats.causes === 0) d.warnings.push('No se extrajo ninguna causa: revise que el PDF sea una exportación PHAWorks con texto (no escaneado).');
  const noRisk = cons.filter(c => !c.risk).length;
  if (cons.length && noRisk / cons.length > 0.9) d.warnings.push('Más del 90 % de las consecuencias no tiene nivel de riesgo: el formato de columnas podría ser distinto al calibrado.');
  delete d.worksheetPages;
  return d;
}
