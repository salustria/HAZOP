// Visor interactivo de un HAZOP (compartido por la consulta pública y la vista previa del administrador)
import { t, lang } from './i18n.js';
import * as ctr from './content-tr.js';
import { prepSifs, sifTabHTML } from './sif-view.js';
import { prepNotes, notesTabHTML, filterNotes, exportNotesXlsx } from './notes-view.js';
const tx = ctr.tx;
export { t };
const tr = t;
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtRev = r => !r ? '—' : /^rev/i.test(String(r).trim()) ? String(r).trim() : 'Rev. ' + r;
// Colores según la Matriz de Tolerabilidad de Riesgos: 1–2 rojo, 3 naranja, 4–5 verde

export const GW = { 'More': 'Más', 'Less': 'Menos', 'Inverse': 'Inverso', 'Part of': 'Parte de', 'Different than': 'Diferente de', 'Loss of': 'Pérdida de', 'Misdirected': 'Mal direccionado', 'No': 'No', 'As well as': 'Además de', 'Other than': 'Distinto de' };
const PARAM = { Flow: 'Flujo', Level: 'Nivel', Pressure: 'Presión', Temperature: 'Temperatura', Composition: 'Composición', Contamination: 'Contaminación', Density: 'Densidad', Reaction: 'Reacción', Viscosity: 'Viscosidad' };
export const gwL = g => lang === 'en' ? (g || '') : (GW[g] || g || '');
export const paramEs = p => !p ? '' : lang === 'en' ? p : p.startsWith('Service') ? 'Servicios (energía, vapor, aire, agua, blanketing)' : (PARAM[p] || p);
const DEVMAP = [[/^More Flow/, 'Más flujo'], [/^Less Flow/, 'Menos flujo'], [/^No Flow/, 'Sin flujo'], [/^Inverse Flow/, 'Flujo inverso'], [/^Higher Temperature/, 'Mayor temperatura'], [/^Lower Temperature/, 'Menor temperatura'],
  [/^Higher Pressure/, 'Mayor presión'], [/^Lower Pressure/, 'Menor presión'], [/^Higher Level/, 'Mayor nivel'], [/^Lower Level/, 'Menor nivel'], [/^Part of Contamination/, 'Contaminación'],
  [/^Different Composition/, 'Composición diferente'], [/^Loss of Service/, 'Pérdida de servicios'], [/^No Service/, 'Sin servicios'], [/^Higher Density/, 'Mayor densidad'], [/^Lower Density/, 'Menor densidad'], [/^Misdirected Flow/, 'Flujo mal direccionado']];
export function devEs(d) {
  if (!d) return '';
  if (lang === 'en') return d;
  for (const [re, es] of DEVMAP) if (re.test(d)) { const rest = d.replace(re, '').trim(); return es + (rest && !/^(Loss|No) Service/.test(d) ? ' — ' + rest : ''); }
  return d;
}
// Desviación = palabra guía + parámetro (sin el detalle de cada hoja). Clave para el filtro y nombre legible.
const paramKey = p => (p || '').startsWith('Service') ? 'Service' : (p || '');
// Palabra guía: si el PDF la trae cortada (p. ej. "... se"), se deduce del texto de la desviación ("Inverse Flow").
const GWDEV = [[/^(More|Higher)\b/i, 'More'], [/^(Less|Lower)\b/i, 'Less'], [/^Inverse\b/i, 'Inverse'], [/^Part of\b/i, 'Part of'], [/^Different\b/i, 'Different than'], [/^Loss of\b/i, 'Loss of'], [/^Misdirected\b/i, 'Misdirected'], [/^No\b/i, 'No'], [/^As well as\b/i, 'As well as'], [/^Other than\b/i, 'Other than']];
export const normGw = s => GW[s.gw] ? s.gw : (GWDEV.find(([re]) => re.test(s.dev || ''))?.[1] || s.gw);
export const devKey = s => (s.gw || '') + '|' + paramKey(s.param);
export function devName(gw, param) {
  const p = paramKey(param);
  const en = /^(More|Less)$/.test(gw) && p !== 'Flow' && p !== 'Service' ? (gw === 'More' ? 'Higher ' : 'Lower ') + p
    : gw === 'Different than' ? 'Different ' + p : `${gw || ''} ${p}`.trim();
  if (lang === 'en') return en;
  const es = devEs(en);
  return es !== en ? es : `${gwL(gw)} ${paramEs(param).toLowerCase()}`.trim();
}
// Matriz de tolerabilidad de riesgos (Ilustración 1): filas = probabilidad 1–6, columnas = severidad A–E. [riesgo, requisito, color g/o/r]
export const RMX = [
  ['10⁻¹', [[3, 'SIL a', 'o'], [2, 'SIL 1', 'r'], [1, 'SIL 2', 'r'], [1, 'NS', 'r'], [1, 'NS', 'r']]],
  ['10⁻²', [[4, 'NR', 'g'], [3, 'SIL a', 'o'], [2, 'SIL 1', 'r'], [1, 'SIL 3', 'r'], [1, 'NS', 'r']]],
  ['10⁻³', [[5, 'NR', 'g'], [4, 'NR', 'g'], [3, 'SIL a', 'o'], [2, 'SIL 2', 'r'], [1, 'SIL 3', 'r']]],
  ['10⁻⁴', [[5, 'NR', 'g'], [4, 'NR', 'g'], [3, 'NR', 'o'], [2, 'SIL 1', 'o'], [2, 'SIL 2', 'r']]],
  ['10⁻⁵', [[5, 'NR', 'g'], [5, 'NR', 'g'], [4, 'NR', 'g'], [3, 'SIL a', 'o'], [2, 'SIL 1', 'o']]],
  ['10⁻⁶', [[5, 'NR', 'g'], [5, 'NR', 'g'], [5, 'NR', 'g'], [4, 'NR', 'g'], [3, 'SIL a', 'o']]]];
const riskMatrixHTML = () => `<h2 style="margin-top:22px">${t('Matriz de tolerabilidad de riesgos')}</h2>
  <div class="rmx-wrap"><table class="rmx">
    <tr><th colspan="2" class="rmx-ax">${t('Probabilidad')}<br><small>${t('(ev/año)')}</small></th><th colspan="5" class="rmx-ax">${t('Severidad')}</th></tr>
    ${RMX.map(([f, row], i) => `<tr><th class="rmx-lik">${i + 1}</th><th class="rmx-f">${f}</th>${row.map(([r, t, c]) => `<td class="rmx-c${c}"><span class="rmx-r">${r}</span><b>${t}</b></td>`).join('')}</tr>`).join('')}
    <tr><th colspan="2"></th>${['A', 'B', 'C', 'D', 'E'].map(l => `<th class="rmx-sev">${l}</th>`).join('')}</tr>
  </table></div>
  <div class="meta">${t('Número en la esquina = nivel de riesgo asignado. Texto central = requisito de integridad (NR · SIL a · SIL 1–3 · NS) según la matriz corporativa.')}</div>`;
const CELLCOL = { g: 'var(--rk-grn)', o: 'var(--rk-org)', r: 'var(--rk-red)' };
const KRANK = { r: 0, o: 1, g: 2 };
// Color (r/o/g) de la celda exacta (severidad × probabilidad); si no se puede ubicar, por número de riesgo
export const cellK = c => { const row = RMX[(+c.lik || 0) - 1], cell = row && row[1]['ABCDE'.indexOf(String(c.sev || '').trim().toUpperCase())];
  const r = +c.risk; return cell ? cell[2] : r <= 2 ? 'r' : r === 3 ? 'o' : 'g'; };
export const kcol = k => ({ bg: CELLCOL[k] || 'var(--rn)', fg: k === 'r' ? '#fff' : k ? 'var(--rk-ink)' : '#fff' });
const consCol = c => kcol(cellK(c));
// El más crítico de dos {r, k}: menor nivel de riesgo (1 = mayor riesgo); a igual nivel, la celda más severa
export const worse = (a, b) => !a ? b : !b ? a : (b.r < a.r || (b.r === a.r && KRANK[b.k] < KRANK[a.k])) ? b : a;
// Riesgo crítico de un conjunto de consecuencias ({risk, sev, lik}): el de menor valor
export const critOf = cons => cons.reduce((best, c) => { const r = +c.risk; return r >= 1 && r <= 5 ? worse(best, { r, k: cellK(c) }) : best; }, null);
// Denominación por color de la matriz: rojo = alto, naranja = medio, verde = bajo
export const KNAME = lang === 'en' ? { r: 'high', o: 'medium', g: 'low' } : { r: 'alto', o: 'medio', g: 'bajo' };
// "riesgo alto" / "high risk"
export const kLabel = (k, cap) => { const s = lang === 'en' ? `${KNAME[k]} risk` : `riesgo ${KNAME[k]}`; return cap ? s[0].toUpperCase() + s.slice(1) : s; };
export const critBadge = cr => cr ? `<span class="badge rlabel" style="background:${kcol(cr.k).bg};color:${kcol(cr.k).fg}" title="${t('Riesgo más crítico entre sus consecuencias: nivel {r} (1 = mayor riesgo)', { r: cr.r })}">${kLabel(cr.k, true)}</span>` : `<span class="badge rn rlabel">${t('Sin riesgo')}</span>`;
export const CAT = lang === 'en' ? { SAF: 'People safety', ECO: 'Economic / assets', ENV: 'Environment', LOC: 'Loss of containment', REP: 'Reputation' } : { SAF: 'Seguridad de personas', ECO: 'Económico / activos', ENV: 'Ambiente', LOC: 'Pérdida de contención', REP: 'Reputación' };
const EQTYPE = lang === 'en' ? { A: 'Air cooler', B: 'Boiler', C: 'Column / tower', D: 'Vessel / drum', E: 'Heat exchanger', F: 'Filter', FA: 'Air blower', G: 'Generator', H: 'Furnace / steam generator', J: 'Ejector', K: 'Compressor', L: 'Stack', M: 'Mixer', P: 'Pump', R: 'Reactor', RG: 'Regenerator', SB: 'Scrubber', SV: 'Slide valve', STP: 'Steam turbine', T: 'Tank', TK: 'Tank', X: 'Package / special', Y: 'Package / special' } : { A: 'Aeroenfriador', B: 'Caldera', C: 'Columna / torre', D: 'Recipiente / tambor', E: 'Intercambiador', F: 'Filtro', FA: 'Soplador de aire', G: 'Generador', H: 'Horno / generador de vapor', J: 'Eyector', K: 'Compresor', L: 'Chimenea', M: 'Mezclador', P: 'Bomba', R: 'Reactor', RG: 'Regenerador', SB: 'Scrubber', SV: 'Válvula deslizante', STP: 'Turbina de vapor', T: 'Tanque', TK: 'Tanque', X: 'Paquete / especial', Y: 'Paquete / especial' };
export const eqType = t => { const m = t.match(/^[A-Z0-9]+-([A-Z]+)-/); return m ? (EQTYPE[m[1]] || tr('Equipo ({t})', { t: m[1] })) : tr('Equipo'); };

export function createViewer(root, data, opts = {}) {
  // Un mismo contenedor se reutiliza al cambiar de unidad: se retiran los manejadores del visor anterior
  // para que un clic no lo procese también el visor de otra unidad (con sus datos).
  root._viewerAbort?.abort();
  const ac = new AbortController(); root._viewerAbort = ac;
  const on = { signal: ac.signal };
  const S = data.scenarios, NODES = data.nodes;
  const nodeById = Object.fromEntries(NODES.map(n => [n.id, n]));
  S.forEach(s => {
    s.riskSet = new Set(s.cons.map(c => +c.risk).filter(r => r >= 1 && r <= 5));
    s.critR = critOf(s.cons);           // riesgo crítico de la causa = menor nivel entre sus consecuencias
    s.crit = s.critR ? s.critR.r : 0;
    s.ord = s.crit || 99;
    s.gw = normGw(s); s.devK = devKey(s);
    s.cats = [...new Set(s.cons.flatMap(c => (c.cat || '').split(' / ').filter(Boolean)))];
    s.hasSif = s.cons.some(c => c.sg.some(g => g.a2 === 'SIF' || /Interlock|-IS-\d{3}/.test(g.text)));
    const txt = [s.cause, s.notes, s.recs, ...s.cons.map(c => c.text), ...s.cons.flatMap(c => c.sg.map(g => g.text)), s.dev, nodeById[s.node]?.name || ''].join(' ');
    s.creds = new Set(s.cons.flatMap(c => c.sg.map(g => { const a = String(g.a2 ?? '').trim(); return a && a !== '-' ? a : 'NA'; })));
    // Nivel SIL de las salvaguardas (SIF): se toma de notas, recomendaciones y texto de salvaguardas ("SIL 1", "SIL-2", "SIL III"…). "SIL a" (sin requisito) no cuenta.
    s.sils = new Set([s.notes, s.recs, ...s.cons.flatMap(c => c.sg.map(g => g.text))].flatMap(t => [...String(t || '').matchAll(/\bSIL\s*[-–]?\s*([123]|I{1,3})\b/gi)].map(m => String(/^\d$/.test(m[1]) ? +m[1] : m[1].length))));
    s.sevDE = s.cons.some(c => /^[DE]$/i.test(String(c.sev || '').trim()));   // al menos una consecuencia con severidad D o E
    s.txt0 = txt; s.hay = txt.toLowerCase(); s.hayN = s.hay.replace(/[^a-z0-9]/g, '');
  });
  // ---------- Búsqueda solo en la descripción de las salvaguardas (aproximada) ----------
  // Sin distinguir mayúsculas ni tildes; ignora guiones/espacios en tags (psv20201 = PSV-20201)
  // y tolera variaciones de escritura: 1 letra distinta en palabras de 5–7 letras, 2 en las de 8 o más.
  const fold = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const lev = (a, b, max) => {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let rowMin = i;
      for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); rowMin = Math.min(rowMin, cur[j]); }
      if (rowMin > max) return max + 1; prev = cur;
    }
    return prev[b.length];
  };
  const sgIndex = s => {
    const txt = fold(s.cons.flatMap(c => c.sg.flatMap(g => { const tr0 = tx(g.text); return tr0 && tr0 !== g.text ? [g.text, tr0] : [g.text]; })).join(' \n '));
    s.sgHay = txt; s.sgHayN = txt.replace(/[^a-z0-9]/g, ''); s.sgTok = [...new Set(txt.split(/[^a-z0-9]+/).filter(w => w.length >= 4))];
  };
  const sgWords = () => fold(st.sgq).split(/\s+/).filter(w => w.length >= 2);
  const sgWordMatch = (s, w) => {
    if (s.sgHay.includes(w)) return true;
    const wn = w.replace(/[^a-z0-9]/g, ''); if (wn.length >= 3 && s.sgHayN.includes(wn)) return true;
    if (wn.length < 5) return false;
    const max = wn.length >= 8 ? 2 : 1;
    return s.sgTok.some(tok => lev(tok, wn, max) <= max || (tok.length > wn.length && lev(tok.slice(0, wn.length), wn, max) <= max));
  };
  const matchSg = s => { const ws = sgWords(); return !ws.length || ws.every(w => sgWordMatch(s, w)); };
  S.forEach(sgIndex);

  NODES.forEach(n => { const ss = S.filter(s => s.node === n.id); n.count = ss.length; n.critR = ss.reduce((a, s) => worse(a, s.critR), null);
    // Colores (alto/medio/bajo) presentes entre todas las consecuencias del nodo, según su celda en la matriz
    const ks = new Set(ss.flatMap(s => s.cons.filter(c => +c.risk >= 1 && +c.risk <= 5).map(cellK))); n.ks = ['r', 'o', 'g'].filter(k => ks.has(k)); n.hi = ss.filter(s => s.crit && s.crit <= 2).length; });

  const st = Object.assign({ view: 'nodes', node: NODES[0]?.id, q: '', param: '', dev: '', cat: '', hideRef: false, sevDE: false, cred: '', sil: '', eqq: '', risks: [], fnode: '', sgq: '', sifq: '', sifSil: '', sifNoSil: false, nnode: '', noteq: '' }, opts.initial || {});
  if (st.node !== 0 && !nodeById[st.node]) st.node = NODES[0]?.id;   // 0 = todos los nodos
  st.open = new Set(); st.sifOpen = new Set();
  // SIF de la unidad (solo en la consulta; la vista previa del administrador no las recibe)
  const hasSif = data.sif !== undefined;
  const SIFD = hasSif ? prepSifs(data.sif, S, eqType) : null;
  const NOTES = prepNotes(S);   // notas del equipo HAZOP agrupadas por nodo
  if (st.view === 'sis' && !hasSif) st.view = 'nodes';
  root.innerHTML = `<nav class="tabs subtabs" style="margin-bottom:12px;border-bottom:2px solid var(--line)"></nav><div class="layout"><aside class="side"></aside><div class="content"></div></div>`;
  const $ = sel => root.querySelector(sel);
  const TABS = [['nodes', t('Nodos')], ['eq', t('Equipos')], ['high', t('Mayor riesgo')], ...(hasSif ? [['sis', t('Funciones instrumentadas de seguridad')]] : []), ['sif', t('Interlocks (HAZOP)')], ['notes', t('Notas HAZOP')], ['legend', t('Leyenda')]];

  const hl = text => {
    let h = esc(text);
    h = h.replace(/\b((?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,4}-[A-Z]{1,5}-\d{3,5}(?: [A-D](?:\/[A-D])*)?)/g, '<span class="tag" data-tag="$1">$1</span>');
    const q = st.q.trim();
    if (q.length >= 2) {
      const words = q.split(/\s+/).filter(w => w.length >= 2).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      if (words.length) h = h.replace(new RegExp('(' + words.join('|') + ')(?![^<]*>)', 'gi'), '<mark>$1</mark>');
    }
    return h;
  };
  // Resalta en las salvaguardas las coincidencias exactas del buscador de salvaguardas
  const hlSg = h => {
    const ws = st.sgq.trim().split(/\s+/).filter(w => w.length >= 2).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return ws.length ? h.replace(new RegExp('(' + ws.join('|') + ')(?![^<]*>)', 'gi'), '<mark class="sgm">$1</mark>') : h;
  };
  const matchQ = s => { const q = st.q.trim().toLowerCase(); if (!q) return true; return q.split(/\s+/).every(w => { const wn = w.replace(/[^a-z0-9]/g, ''); return s.hay.includes(w) || (wn.length >= 3 && s.hayN.includes(wn)); }); };
  const isRef = s => !s.cons.length || s.cons.every(c => !c.risk);
  const oneNode = () => st.view === 'nodes' && !st.q.trim();
  const pass = s => (!st.fnode || oneNode() || s.node === +st.fnode) && (!st.param || s.param === st.param) && (!st.dev || s.devK === st.dev) && (!st.risks.length || st.risks.includes(s.critR?.k)) && (!st.cat || s.cats.includes(st.cat)) && (!st.hideRef || !isRef(s)) && (!st.sevDE || s.sevDE) && (!st.sil || (st.sil === 'any' ? s.sils.size > 0 : s.sils.has(st.sil))) && (!st.cred || s.creds.has(st.cred)) && matchQ(s) && matchSg(s);

  let sgTmr, sgAuto = false;
  // Probabilidad de la consecuencia = A1 (frecuencia de la causa) + suma de créditos A2 de sus salvaguardas (máx. 6).
  // Fila n de la matriz = 10⁻ⁿ por año: cada crédito hace el escenario 10 veces menos frecuente. Las SIF no suman crédito.
  const EVERY = ['10', '100', '1 000', '10 000', '100 000', '1 000 000'];
  const every = n => t('1 vez cada {y} años', { y: EVERY[Math.min(6, Math.max(1, n)) - 1] });
  function likHTML(s, c) {
    const a1 = parseInt(s.a1, 10), lik = parseInt(c.lik, 10);
    if (!(a1 >= 1) || !(lik >= 1)) return '';
    const creds = c.sg.map(g => String(g.a2 ?? '').trim()).filter(a => /^\d+$/.test(a)).map(Number);
    const sum = creds.reduce((a, b) => a + b, 0), raw = a1 + sum, calc = Math.min(6, raw), sif = c.sg.some(g => g.a2 === 'SIF');
    const chips = creds.length ? creds.map(n => `<i class="lk-c">${n}</i>`).join('<span class="lk-plus">+</span>') + (creds.length > 1 ? ` <span class="lk-eqs">= ${sum}</span>` : '') : `<i class="lk-c none">0</i>`;
    return `<div class="likcalc"><div class="lk-t">${t('¿Cómo se obtiene la probabilidad?')}</div>
      <div class="lk-eq">
        <span class="lk-box a1" title="${t('Frecuencia de la causa sin salvaguardas')}"><small>A1 · ${t('causa')}</small><b>${a1}</b></span>
        <span class="lk-op">+</span>
        <span class="lk-box a2" title="${t('Suma de los créditos de las salvaguardas')}"><small>A2 · ${t('créditos de salvaguardas')}</small><b>${chips}</b></span>
        <span class="lk-op">=</span>
        <span class="lk-box pr" title="${t('Probabilidad')}"><small>${t('Probabilidad')}</small><b>${raw > 6 ? `${raw} → ` : ''}${calc}</b></span>
      </div>
      <div class="lk-note">${creds.length ? t('Cada crédito hace el escenario 10 veces menos frecuente: de {a} (solo la causa) a {b} (con las salvaguardas).', { a: every(a1), b: every(calc) }) : t('Sin salvaguardas con crédito: la probabilidad es la de la causa ({a}).', { a: every(a1) })}
        ${raw > 6 ? ' ' + t('La matriz llega hasta 6, por eso se toma 6.') : ''}
        ${sif ? ' ' + t('Las SIF no suman crédito aquí: se evalúan aparte con su nivel SIL.') : ''}</div>
      ${calc !== lik ? `<div class="lk-warn">${t('En la hoja HAZOP figura Probabilidad {l}, distinta de la suma ({c}). Prevalece el valor del estudio.', { l: lik, c: calc })}</div>` : ''}</div>`;
  }
  function scenarioHTML(s, showNode) {
    const n = nodeById[s.node];
    const cons = s.cons.map(c => {
      const cats = (c.cat || '').split(' / ').filter(Boolean).map(k => `<span class="cat ${esc(k)}" title="${esc(CAT[k] || k)}">${esc(k)}</span>`).join('');
      const sgs = c.sg.length ? `<div class="sgs"><h4>${t('Salvaguardas')}</h4>${c.sg.map(g => {
        const a = g.a2, cls = a === 'SIF' ? 'ipl sif' : (a && a !== '-') ? 'ipl cred' : 'ipl';
        const lab = a === 'SIF' ? 'SIF' : (a && a !== '-') ? t('Créd. {n}', { n: esc(a) }) : t('No acred.');
        const tip = a === 'SIF' ? t('Función instrumentada de seguridad: no suma crédito a la probabilidad') : (a && a !== '-') ? t('Crédito A2: suma {n} a la probabilidad', { n: esc(a) }) : t('Sin crédito: no suma a la probabilidad');
        return `<div class="sg"><span class="${cls}" title="${tip}">${lab}</span><div>${hlSg(hl(tx(g.text)))}</div></div>`;
      }).join('')}</div>` : '';
      const r = +c.risk;
      const mx = c.risk ? `<div class="mx"><div data-tip="${t('Severidad')}" aria-label="${t('Severidad')}"><small>${t('Sev.')}</small><b>${esc(c.sev || '—')}</b></div><div data-tip="${t('Probabilidad = A1 + créditos A2')}" aria-label="${t('Probabilidad')}"><small>${t('Prob.')}</small><b>${esc(c.lik || '—')}</b></div><div data-tip="${t('Nivel de riesgo')}" aria-label="${t('Nivel de riesgo')}" style="background:${consCol(c).bg};color:${consCol(c).fg};border-color:transparent"><small style="color:inherit;opacity:.85">${t('Riesgo')}</small><b>${esc(c.risk)}</b></div></div>` : '';
      return `<div class="cons"><div class="conshead"><div class="grow">${cats}${hl(tx(c.text))}</div>${mx}</div>${c.risk ? likHTML(s, c) : ''}${sgs}</div>`;
    }).join('');
    if (sgAuto && st.sgq.trim()) st.open.add(s.id);   // al buscar en salvaguardas se abren las causas encontradas
    return `<div class="sc${st.open.has(s.id) ? ' open' : ''}" data-id="${s.id}" data-k="${s.critR?.k || ''}">
      <div class="schead"><span class="chev">›</span><div class="grow">
        <div class="lbl">${esc(devEs(s.dev))}${showNode ? ` · ${t('Nodo {n}', { n: s.node })}` : ''}</div>
        <div class="cause">${hl(tx(s.cause))}${s.a1 && s.a1 !== '-' ? ` <span class="a1tag" title="${t('A1: frecuencia de la causa sin salvaguardas. Es el punto de partida de la probabilidad.')}">A1: ${esc(s.a1)}</span>` : ''}</div>
        <div class="sub">${t('{n} consecuencia(s)', { n: s.cons.length })} · ${t('{n} salvaguarda(s)', { n: s.cons.reduce((a, c) => a + c.sg.length, 0) })}${s.hasSif ? ` · <b>${t('con SIF/interlock')}</b>` : ''}${s.sils.size ? ` · <b>${[...s.sils].sort().map(v => 'SIL ' + v).join(', ')}</b>` : ''}${showNode ? ' · ' + esc(tx(n?.name)) : ''}</div>
      </div>${critBadge(s.critR)}</div>
      <div class="scbody">${cons || `<div class="meta" style="padding-top:8px">${t('Sin consecuencias peligrosas registradas / referencia a otro parámetro o nodo.')}</div>`}
        ${s.notes ? `<div class="notes"><h4>${t('Notas del equipo HAZOP')}</h4>${hl(tx(s.notes))}</div>` : ''}
        ${s.recs ? `<div class="recs"><h4>${t('Recomendaciones')}</h4>${hl(tx(s.recs))}</div>` : ''}
        <div class="refline">${t('Trazabilidad: Nodo {n} · Parámetro {p} · Desviación original: “{d}” · Hoja HAZOP pág. {g}', { n: s.node, p: esc(s.param), d: esc(s.dev), g: s.page })}</div></div></div>`;
  }
  const CRED = [['', t('Todos')], ['1', t('Créd. {n}', { n: 1 })], ['2', t('Créd. {n}', { n: 2 })], ['3', t('Créd. {n}', { n: 3 })], ['SIF', 'SIF'], ['NA', t('No acred.')]];
  const SILS = [['', t('Todos')], ['any', t('SIL 1, 2 o 3')], ['1', 'SIL 1'], ['2', 'SIL 2'], ['3', 'SIL 3']];
  const nodeOpts = sel => NODES.map(n => `<option value="${n.id}"${String(n.id) === String(sel) ? ' selected' : ''}>${t('Nodo {n}', { n: n.id })} · ${esc(tx(n.name))}</option>`).join('');
  const filters = (params, ilk, devs) => `<div class="card filters">
    ${oneNode() ? '' : `<span class="nodef"><label class="l">${t('Nodo')}</label><select data-f="fnode"><option value="">${t('Todos')}</option>${nodeOpts(st.fnode)}</select></span>`}
    ${params ? `<span><label class="l">${t('Parámetro')}</label><select data-f="param"><option value="">${t('Todos')}</option>${params.map(p => `<option value="${esc(p)}"${st.param === p ? ' selected' : ''}>${esc(paramEs(p))}</option>`).join('')}</select></span>` : ''}
    ${devs ? `<span title="${t('Palabra guía')} + ${t('Parámetro')}"><label class="l">${t('Desviación')}</label><select data-f="dev"><option value="">${t('Todas')}</option>${devs.map(([k, l]) => `<option value="${esc(k)}"${st.dev === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></span>` : ''}
    ${ilk ? '' : `<span class="rfilter" title="${t('Muestra las causas según su riesgo más crítico: alto (rojo), medio (naranja) o bajo (verde) según la matriz')}"><label class="l">${t('Nivel de riesgo')}</label><button class="rchip all${st.risks.length ? '' : ' on'}" data-act="risk" data-rv="all">${t('Todos')}</button>${['r', 'o', 'g'].map(k => `<button class="rchip${st.risks.includes(k) ? ' on' : ''}" data-act="risk" data-rv="${k}" style="--c:${kcol(k).bg};--ci:${kcol(k).fg}" aria-pressed="${st.risks.includes(k)}">${KNAME[k].toUpperCase()}</button>`).join('')}</span>`}
    <span><label class="l">${t('Categoría')}</label><select data-f="cat"><option value="">${t('Todas')}</option>${Object.entries(CAT).map(([k, v]) => `<option value="${k}"${st.cat === k ? ' selected' : ''}>${k} · ${v}</option>`).join('')}</select></span>
    <label><input type="checkbox" data-f="hideRef"${st.hideRef ? ' checked' : ''}> ${t('Ocultar causas sin riesgo / referencias')}</label>
    <span class="sgsearch" title="${t('Busca solo en la descripción de las salvaguardas. No distingue mayúsculas ni tildes y tolera pequeñas diferencias de escritura.')}"><label class="l" for="sgq">${t('Buscar en salvaguardas')}</label><input type="search" id="sgq" data-sgq value="${esc(st.sgq)}" placeholder="${t('ej. PSV, interlock, check valve')}" autocomplete="off"></span>
    ${ilk ? `<span title="${t('Muestra las causas con al menos una salvaguarda con este crédito (columna A2)')}"><label class="l">${t('Crédito de salvaguardas')}</label><select data-f="cred">${CRED.map(([v, l]) => `<option value="${v}"${st.cred === v ? ' selected' : ''}>${l}</option>`).join('')}</select></span>` : ''}
    ${ilk ? `<span title="${t('Causas cuyas notas, recomendaciones o salvaguardas indican que la SIF cumple un nivel SIL (SIL 1, SIL 2 o SIL 3)')}"><label class="l">${t('Nivel SIL')}</label><select data-f="sil">${SILS.map(([v, l]) => `<option value="${v}"${st.sil === v ? ' selected' : ''}>${l}</option>`).join('')}</select></span>` : ''}
    ${ilk ? `<label title="${t('Causas con al menos una consecuencia de severidad D o E (las más severas de la matriz). Se activa automáticamente al abrir esta vista.')}"><input type="checkbox" data-f="sevDE"${st.sevDE ? ' checked' : ''}> ${t('Solo severidad D y E')}</label>` : ''}
    <span style="margin-left:auto"><button class="btn" data-act="expand">${t('Expandir todo')}</button> <button class="btn" data-act="collapse">${t('Contraer')}</button></span></div>`;

  let lastRes = [];
  // Descripción legible de los filtros activos (para el encabezado del Excel)
  const filterText = () => [
    st.fnode && `${t('Nodo')}: ${st.fnode} · ${tx(nodeById[st.fnode]?.name || '')}`,
    st.risks.length && `${t('Nivel de riesgo')}: ${['r', 'o', 'g'].filter(k => st.risks.includes(k)).map(k => KNAME[k].toUpperCase()).join(', ')}`,
    st.cat && `${t('Categoría')}: ${st.cat} · ${CAT[st.cat]}`,
    st.cred && `${t('Crédito de salvaguardas')}: ${CRED.find(c => c[0] === st.cred)?.[1]}`,
    st.sil && `${t('Nivel SIL')}: ${SILS.find(x => x[0] === st.sil)?.[1]}`,
    st.sevDE && t('Solo severidad D y E'),
    st.hideRef && t('Ocultar causas sin riesgo / referencias'),
    st.q.trim() && `${t('Búsqueda')}: “${st.q.trim()}”`,
    st.sgq.trim() && `${t('Buscar en salvaguardas')}: “${st.sgq.trim()}”`,
  ].filter(Boolean).join(' · ');

  // ---------- Traducción del contenido (traductor integrado de Chrome) ----------
  const ALLTXT = [...new Set([...NODES.map(n => n.name), ...S.flatMap(s => [s.cause, s.notes, s.recs, ...s.cons.flatMap(c => [c.text, ...c.sg.map(g => g.text)])])].filter(Boolean))];
  const trs = { st: ctr.applies ? 'checking' : 'off', done: 0, total: 0, phase: '', err: '' };
  const rehay = () => S.forEach(s => {
    const extra = ctr.isOn() ? [s.cause, s.notes, s.recs, ...s.cons.flatMap(c => [c.text, ...c.sg.map(g => g.text)])].map(x => x && tx(x) !== x ? tx(x) : '').join(' ') : '';
    s.hay = (s.txt0 + ' ' + extra).toLowerCase(); s.hayN = s.hay.replace(/[^a-z0-9]/g, '');
    sgIndex(s);
  });
  const busyInput = () => { const a = document.activeElement; return a && root.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName); };
  let deferred = false;
  const refresh = () => {
    rehay();
    if (busyInput()) { if (!deferred) { deferred = true; root.addEventListener('focusout', () => { deferred = false; setTimeout(render, 0); }, { once: true, signal: ac.signal }); } return; }
    render();
  };
  const progText = () => trs.phase === 'download' ? t('Descargando el modelo de traducción de Chrome… {p} %', { p: Math.round(trs.done * 100) }) : t('Traduciendo contenido… {d} de {n} frases', { d: trs.done, n: trs.total });
  function startTr() {
    if (!ctr.pending(ALLTXT)) { trs.st = 'done'; rehay(); render(); return; }
    trs.st = 'running'; trs.phase = ''; trs.done = 0; render();
    ctr.translateAll(ALLTXT, {
      onProgress: (d, n, ph) => { trs.done = d; trs.total = n; trs.phase = ph; const el = root.querySelector('[data-ctrprog]'); if (el) el.textContent = progText(); },
      onBatch: refresh,
    }).then(() => { trs.st = 'done'; refresh(); })
      .catch(e => { console.error(e); trs.st = 'error'; trs.err = e?.message || String(e); render(); });
  }
  function trBar() {
    if (!ctr.applies || trs.st === 'off' || trs.st === 'checking') return '';
    const note = `<span class="trnote">${t('Traductor integrado de Chrome: se ejecuta en este equipo, el texto no se envía a internet.')}</span>`;
    if (trs.st === 'running') return `<div class="trbar run"><span class="spin"></span><span data-ctrprog>${progText()}</span>${note}</div>`;
    if (ctr.isOn() && !ctr.pending(ALLTXT)) return `<div class="trbar on"><span>🌐 ${t('Contenido traducido automáticamente del inglés. Ante cualquier duda prevalece el texto original del estudio.')}</span><button class="btn" data-act="ctr-orig">${t('Ver original (inglés)')}</button></div>`;
    if (trs.st === 'unsupported' || trs.st === 'unavailable')
      return ctr.pending(ALLTXT) ? `<div class="trbar muted">${t('El contenido del estudio está en inglés. Para traducirlo al español, abra el portal en Google Chrome de escritorio (versión 138 o superior).')}</div>`
        : `<div class="trbar"><span>${t('El contenido del estudio está en inglés.')}</span><button class="btn primary" data-act="ctr-start">${t('Traducir contenido al español')}</button></div>`;
    const err = trs.st === 'error' ? `<span class="trerr">${t('No se pudo completar la traducción: {e}', { e: esc(trs.err) })}</span>` : '';
    return `<div class="trbar"><span>${t('El contenido del estudio está en inglés.')}</span><button class="btn primary" data-act="ctr-start">${ctr.isOn() ? t('Completar traducción al español') : t('Traducir contenido al español')}</button>${err}${note}</div>`;
  }
  if (ctr.applies) ctr.status().then(av => {
    trs.st = av;
    if (ctr.isOn() && av === 'available') startTr();      // ya autorizado y modelo descargado: traducir sin pedir clic
    else { if (ctr.isOn()) rehay(); render(); }
  });
  if (ctr.isOn()) rehay();

  function render() {
    $('.subtabs').innerHTML = TABS.map(([v, l]) => `<button data-view="${v}" class="${st.view === v && !st.q ? 'on' : ''}">${l}</button>`).join('');
    // En la pestaña de funciones instrumentadas de seguridad no se muestra la lista de nodos: el contenido ocupa todo el ancho
    root.querySelector('.layout').classList.toggle('noside', (st.view === 'sis' || st.view === 'notes') && !st.q.trim());
    $('.side').innerHTML = `<h3>${t('Nodos del estudio ({n})', { n: NODES.length })}</h3>` + NODES.map(n => `<button class="nodebtn${st.view === 'nodes' && !st.q && st.node === n.id ? ' on' : ''}" data-node="${n.id}"><span class="risksq" title="${t('Niveles de riesgo presentes en el nodo: {l}', { l: n.ks.length ? n.ks.map(k => kLabel(k)).join(', ') : t('sin riesgo asignado') })}">${n.ks.length ? n.ks.map(k => `<i style="background:${kcol(k).bg}"></i>`).join('') : '<i class="none"></i>'}</span><b>${n.id}</b>${esc(tx(n.name))}<small>${t('{n} causas · {h} con riesgo 1–2', { n: n.count, h: n.hi })}</small></button>`).join('');
    const c = $('.content');
    const nodeSel = `<div class="card nodebar"><label class="l" for="nodebar-sel">${t('Nodo')}</label><select id="nodebar-sel" data-f="node"><option value="0"${st.node === 0 ? ' selected' : ''}>${t('Todos los nodos ({n})', { n: NODES.length })}</option>${nodeOpts(st.node)}</select></div>`;
    let html = '';
    if (st.q.trim() && st.view !== 'legend') {
      const res = S.filter(pass).sort((a, b) => a.ord - b.ord || a.node - b.node);
      const qn = st.q.toLowerCase().replace(/[^a-z0-9]/g, '');
      const eqHit = qn.length >= 3 ? Object.keys(data.equipment).filter(t => t.toLowerCase().replace(/[^a-z0-9]/g, '').includes(qn)) : [];
      const byNode = {}; res.forEach(s => (byNode[s.node] = byNode[s.node] || []).push(s));
      html = `<div class="card"><h2>${t('Resultados para “{q}”', { q: esc(st.q) })}</h2><div class="meta">${t('{n} causa(s) en {m} nodo(s)', { n: res.length, m: Object.keys(byNode).length })} · <a href="#" data-act="clearq">${t('Limpiar búsqueda')}</a></div>
        ${eqHit.length ? `<div class="chips">${eqHit.slice(0, 20).map(t => `<span class="chip eq" data-tag="${t}">${t} · ${eqType(t)} · ${tr('nodos {l}', { l: data.equipment[t].nodes.join(', ') })}</span>`).join('')}</div>` : ''}</div>${filters(null)}` +
        (res.length ? Object.entries(byNode).sort((a, b) => a[0] - b[0]).map(([nid, arr]) => `<div class="devgroup"><span class="gw">${t('Nodo {n}', { n: nid })}</span><h3>${esc(tx(nodeById[nid].name))}</h3></div>` + arr.map(s => scenarioHTML(s, false)).join('')).join('')
          : `<div class="empty">${t('Sin coincidencias. Pruebe con el tag sin prefijo (ej. “P-110”) o con otra palabra.')}</div>`);
    } else if (st.view === 'nodes') {
      const all = st.node === 0, n = nodeById[st.node]; const ss = all ? S : S.filter(s => s.node === n.id);
      const params = [...new Set(ss.map(s => s.param))];
      // Desviaciones del nodo (limitadas al parámetro elegido); si la elegida ya no aplica, se quita
      const devs = [...new Map(ss.filter(s => !st.param || s.param === st.param).map(s => [s.devK, devName(s.gw, s.param)])).entries()];
      if (st.dev && !devs.some(([k]) => k === st.dev)) st.dev = '';
      const shown = ss.filter(pass); if (all) shown.sort((a, b) => a.node - b.node);   // agrupado por nodo (orden estable)
      html = nodeSel + (all ? `<div class="card"><div class="meta">${t('TODOS LOS NODOS')}</div><h2>${t('{n} nodos del estudio', { n: NODES.length })}</h2>`
        : `<div class="card"><div class="meta">${t('NODO')} ${n.id}</div><h2>${esc(tx(n.name))}</h2>
        <div class="meta">P&ID: ${n.drawings.map(esc).join(' · ')}</div>
        <div class="chips">${n.eq.map(t => `<span class="chip eq" data-tag="${t}">${t}</span>`).join('')}</div>`) + `
        <div class="stats"><div class="stat"><b>${ss.length}</b><span>${t('causas')}</span></div>
        ${['r', 'o', 'g'].map(k => `<div class="stat" style="box-shadow:inset 4px 0 0 ${kcol(k).bg}"><b>${ss.filter(s => s.critR?.k === k).length}</b><span>${kLabel(k).toUpperCase()}</span></div>`).join('')}
        <div class="stat"><b>${ss.filter(s => s.hasSif).length}</b><span>${t('con SIF/interlock')}</span></div></div></div>` + filters(params, false, devs);
      let last = '';
      let lastNode = null;
      for (const s of shown) {
        if (all && s.node !== lastNode) { html += `<div class="devgroup nodegroup"><span class="gw">${t('Nodo {n}', { n: s.node })}</span><h3>${esc(tx(nodeById[s.node]?.name || ''))}</h3></div>`; lastNode = s.node; last = ''; }
        const key = s.param + '|' + s.dev;
        if (key !== last) { html += `<div class="devgroup"><span class="gw">${esc(devEs(s.dev))}</span></div>`; last = key; }
        html += scenarioHTML(s, false);
      }
      if (!shown.length) html += `<div class="empty">${t('Ninguna causa cumple los filtros.')}</div>`;
    } else if (st.view === 'eq') {
      const groups = {}; Object.keys(data.equipment).forEach(t => (groups[eqType(t)] = groups[eqType(t)] || []).push(t));
      html = `<div class="card"><h2>${t('Equipos citados en el HAZOP')}</h2><div class="meta">${t('Toque un equipo para ver todas las causas, consecuencias y salvaguardas donde aparece.')}</div>
        <div class="eqsearch"><input type="search" data-eqq placeholder="${t('Buscar por TAG de equipo (ej. P-110, RG1-K-001)')}" value="${esc(st.eqq)}" autocomplete="off"><span class="meta" data-eqcount></span></div></div>` +
        Object.entries(groups).sort().map(([g, arr]) => `<div class="eqgroup"><div class="devgroup"><h3>${esc(g)}</h3><span class="en">${arr.length}</span></div><div class="eqgrid">${arr.map(t => {
          const e = data.equipment[t]; const hi = S.filter(s => s.eq.some(x => x.startsWith(t)) && s.crit && s.crit <= 2).length;
          return `<button class="eqcard" data-tag="${t}"><div class="t">${t}</div><div class="ty">${esc(g)}</div><div class="n">${tr('{n} causa(s) · nodos {l}', { n: e.n, l: e.nodes.join(', ') })}${hi ? ` · <b>${tr('{n} riesgo 1–2', { n: hi })}</b>` : ''}</div></button>`;
        }).join('')}</div></div>`).join('') + `<div class="empty" data-eqnone hidden>${t('Ningún equipo coincide con el TAG buscado.')}</div>`;
    } else if (st.view === 'high') {
      const res = S.filter(s => s.riskSet.size && pass(s)).sort((a, b) => a.ord - b.ord || a.node - b.node);
      lastRes = res;
      html = `<div class="card cardhead"><div><h2>${t('Escenarios de mayor riesgo')}</h2><div class="meta hrnote">${t('Los escenarios de mayor riesgo son aquellos que tienen severidad D y E. Para priorizar los más representativos, use el filtro «Nivel SIL» y seleccione los que tienen como salvaguarda una SIF con nivel SIL 3, 2 o 1.')}</div><div class="meta">${t('{n} causas ordenadas por nivel de riesgo (1 = mayor riesgo según la matriz) y nodo.', { n: res.length })}</div></div>
        <button class="btn primary" data-act="xlsx"${res.length ? '' : ' disabled'} title="${t('Descarga en Excel las causas filtradas con el formato de la hoja HAZOP')}">⬇ ${t('Exportar a Excel ({n})', { n: res.length })}</button></div>${filters(null, true)}` + (res.length ? res.map(s => scenarioHTML(s, true)).join('') : `<div class="empty">${t('Ninguna causa cumple los filtros.')}</div>`);
    } else if (st.view === 'sis') {
      html = sifTabHTML(SIFD, st, { docUrl: opts.sifDocUrl || (() => '#'), critBadge, devEs, tx });
    } else if (st.view === 'notes') {
      html = notesTabHTML(NOTES, st, { nodes: NODES, nodeById, tx, devEs });
    } else if (st.view === 'sif') {
      const map = {}; S.forEach(s => s.sif.forEach(t => (map[t] = map[t] || []).push(s)));
      const keys = Object.keys(map).sort();
      html = `<div class="card"><h2>${t('SIF e interlocks')}</h2><div class="meta">${t('Interlocks citados como salvaguarda. Toque uno para ver qué escenarios protege. Todo bypass requiere autorización según el procedimiento vigente.')}</div></div>` +
        (keys.length ? `<div class="eqgrid">${keys.map(t => { const arr = map[t]; const mr = arr.reduce((a, s) => worse(a, s.critR), null);
          return `<button class="eqcard" data-tag="${t}" style="box-shadow:inset 5px 0 0 ${kcol(mr?.k).bg}"><div class="t">${t}</div><div class="ty">Interlock / SIF</div><div class="n">${tr('{n} causa(s) · nodos {l}', { n: arr.length, l: [...new Set(arr.map(s => s.node))].join(', ') })} · ${mr ? `${kLabel(mr.k)} ${mr.r}` : tr('sin riesgo')}</div></button>`; }).join('')}</div>` : `<div class="empty">${t('No se identificaron interlocks (formato IS-NN o XXX-IS-NNN).')}</div>`);
    } else {
      html = `<div class="card legend"><h2>${t('Cómo leer cada escenario')}</h2>
        <p>${t('<b>Causa</b> → qué inicia la desviación. <b>Consecuencias</b> → qué puede pasar si ninguna salvaguarda actúa. <b>Salvaguardas</b> → qué la previene o mitiga. Cada consecuencia tiene la <b>severidad</b>, <b>probabilidad</b> y <b>nivel de riesgo</b> asignados por el equipo HAZOP.')}</p>
        <table><tr><th>${t('Campo')}</th><th>${t('Significado')}</th></tr>
        ${Object.entries(CAT).map(([k, v]) => `<tr><td><span class="cat ${k}">${k}</span></td><td>${v}</td></tr>`).join('')}
        <tr><td>${t('Severidad A–E')}</td><td>${t('A = menos severa … E = más severa (ver matriz)')}</td></tr>
        <tr><td>${t('Probabilidad 1–6')}</td><td>${t('Probabilidad = A1 + suma de créditos A2 (máximo 6). Número mayor = menos frecuente: 1 = una vez cada 10 años … 6 = una vez cada 1 000 000 años')}</td></tr>
        <tr><td>${t('Riesgo')}</td><td>${[1, 2, 3, 4, 5].map(r => `<span class="badge r${r}" style="min-width:34px">${r}</span>`).join(' ')} · ${t('1 = mayor riesgo … 5 = menor riesgo (colores según la matriz)')}</td></tr>
        <tr><td>A1</td><td>${t('Frecuencia de la causa sin salvaguardas (columna A1 del estudio). Es el punto de partida de la probabilidad')}</td></tr>
        <tr><td>${t('“Créd. 1 / 2”')}</td><td>${t('Crédito de la salvaguarda (columna A2): se suma a A1. Cada punto hace el escenario 10 veces menos frecuente')}</td></tr>
        <tr><td>“SIF”</td><td>${t('Función instrumentada de seguridad / interlock acreditado')}</td></tr>
        <tr><td>${t('“No acred.”')}</td><td>${t('Salvaguarda listada sin crédito (p. ej. alarmas)')}</td></tr>
        <tr><td>${t('Palabras guía')}</td><td>${lang === 'en' ? Object.keys(GW).join(' · ') : Object.entries(GW).map(([k, v]) => `${k} = ${v}`).join(' · ')}</td></tr></table>
        ${riskMatrixHTML()}
        <p class="warnbox" style="margin-top:14px">${t('Herramienta de consulta derivada del estudio HAZOP-SIL. No reemplaza al documento controlado, los procedimientos operativos ni la matriz de riesgos corporativa. Verifique en la página indicada de la hoja HAZOP ante cualquier duda.')}</p></div>`;
    }
    c.innerHTML = trBar() + html;
    if (st.view === 'eq' && !st.q.trim()) filterEq();
    opts.onState?.({ view: st.view, node: st.node, q: st.q });
  }

  root.addEventListener('click', e => {
    const t = e.target.closest('[data-tag],[data-node],[data-view],[data-act],.schead');
    if (!t || !root.contains(t)) return;
    if (t.matches('.schead') && t.parentElement.dataset.sif) { const el = t.parentElement, k = el.dataset.sif; el.classList.toggle('open'); el.classList.contains('open') ? st.sifOpen.add(k) : st.sifOpen.delete(k); return; }
    if (t.matches('.schead')) { const el = t.parentElement, id = +el.dataset.id; el.classList.toggle('open'); el.classList.contains('open') ? st.open.add(id) : st.open.delete(id); return; }
    e.preventDefault(); e.stopPropagation();
    if (t.dataset.tag) { setQuery(t.dataset.tag.replace(/ [A-D](\/[A-D])*$/, '')); }
    else if (t.dataset.node) { st.fnode = ''; if (st.view === 'high') { st.risks = []; st.sevDE = false; st.cred = ''; st.sil = ''; } st.node = +t.dataset.node; st.view = 'nodes'; st.q = ''; st.param = ''; st.dev = ''; st.open.clear(); opts.onQueryCleared?.(); render(); scrollTo(0, 0); }
    else if (t.dataset.view) { st.view = t.dataset.view; st.fnode = ''; st.sgq = ''; st.q = ''; st.param = ''; st.dev = ''; st.risks = []; st.sevDE = st.view === 'high'; if (st.view !== 'high') { st.cred = ''; st.sil = ''; } opts.onQueryCleared?.(); render(); }
    else if (t.dataset.act === 'sif-expand') root.querySelectorAll('.sifcard').forEach(el => { el.classList.add('open'); st.sifOpen.add(el.dataset.sif); });
    else if (t.dataset.act === 'sif-collapse') { st.sifOpen.clear(); root.querySelectorAll('.sifcard').forEach(el => el.classList.remove('open')); }
    else if (t.dataset.act === 'sif-hazop') setQuery(t.dataset.q);
    else if (t.dataset.act === 'note-cause') {
      // Abre la causa en la vista de su nodo, desplegada
      const sc = S.find(x => x.id === +t.dataset.sid); if (!sc) return;
      Object.assign(st, { view: 'nodes', node: sc.node, fnode: '', q: '', param: '', dev: '', risks: [], sgq: '' });
      st.open.clear(); st.open.add(sc.id); opts.onQueryCleared?.(); render();
      root.querySelector(`.sc[data-id="${sc.id}"]`)?.scrollIntoView({ block: 'start' });
    }
    else if (t.dataset.act === 'notes-xlsx') {
      t.disabled = true;
      const nf = [st.nnode && `${tr('Nodo')}: ${st.nnode}`, st.noteq.trim() && `${tr('Buscar en notas')}: “${st.noteq.trim()}”`].filter(Boolean).join(' · ');
      exportNotesXlsx(filterNotes(NOTES, st, tx), { nodeById, tx, devEs }, { unit: opts.unit, filters: nf })
        .catch(err => { console.error(err); alert(tr('No se pudo generar el archivo Excel.')); }).finally(() => { t.disabled = false; });
    }
    else if (t.dataset.act === 'expand') root.querySelectorAll('.sc').forEach(el => { el.classList.add('open'); st.open.add(+el.dataset.id); });
    else if (t.dataset.act === 'collapse') { st.open.clear(); root.querySelectorAll('.sc').forEach(el => el.classList.remove('open')); }
    else if (t.dataset.act === 'risk') {
      const v = t.dataset.rv;
      if (v === 'all') st.risks = [];
      else { st.risks = st.risks.includes(v) ? st.risks.filter(x => x !== v) : [...st.risks, v]; if (st.risks.length === 3) st.risks = []; }
      render();
    }
    else if (t.dataset.act === 'xlsx') {
      t.disabled = true; const label = t.textContent; t.textContent = tr('Generando…');
      import('./hazop-xlsx.js').then(m => m.exportHazopXlsx(lastRes, nodeById, { tx, unit: opts.unit, filters: filterText(), view: tr('Escenarios de mayor riesgo'), slug: 'mayor-riesgo' }))
        .catch(err => { console.error(err); alert(tr('No se pudo generar el archivo Excel.')); })
        .finally(() => { t.disabled = false; t.textContent = label; });
    }
    else if (t.dataset.act === 'ctr-start') { ctr.setOn(true); startTr(); }
    else if (t.dataset.act === 'ctr-orig') { ctr.setOn(false); rehay(); render(); }
    else if (t.dataset.act === 'clearq') { st.q = ''; opts.onQueryCleared?.(); render(); }
  }, on);
  // Filtro de la vista Equipos por TAG: se aplica sobre las tarjetas ya dibujadas (sin re-render, para no perder el foco).
  // Ignora guiones y espacios: “p110” encuentra FCC-P-110.
  function filterEq() {
    const q = st.eqq.trim().toLowerCase(), qn = q.replace(/[^a-z0-9]/g, '');
    let n = 0;
    root.querySelectorAll('.eqgroup').forEach(g => {
      let vis = 0;
      g.querySelectorAll('.eqcard').forEach(b => { const t = b.dataset.tag.toLowerCase(); const ok = !q || t.includes(q) || (qn && t.replace(/[^a-z0-9]/g, '').includes(qn)); b.hidden = !ok; vis += ok; });
      g.hidden = !vis; g.querySelector('.en').textContent = q ? t('{v} de {n}', { v: vis, n: g.querySelectorAll('.eqcard').length }) : g.querySelectorAll('.eqcard').length; n += vis;
    });
    const cnt = root.querySelector('[data-eqcount]'); if (cnt) cnt.textContent = q ? t('{n} equipo(s)', { n }) : '';
    const none = root.querySelector('[data-eqnone]'); if (none) none.hidden = !!n;
  }
  root.addEventListener('input', e => {
    if (e.target.matches('[data-eqq]')) { st.eqq = e.target.value; filterEq(); }
    else if (e.target.matches('[data-sgq],[data-sifq],[data-noteq]')) {
      // Buscadores que redibujan la vista: se espera a que el usuario deje de escribir y se devuelve el foco al campo
      const f = ['sgq', 'sifq', 'noteq'].find(k => e.target.matches(`[data-${k}]`)), sel = `[data-${f}]`;
      st[f] = e.target.value; clearTimeout(sgTmr);
      sgTmr = setTimeout(() => {
        const el0 = root.querySelector(sel), pos = el0 === document.activeElement ? el0.selectionStart : null;
        sgAuto = sel === '[data-sgq]'; render(); sgAuto = false;
        const el = root.querySelector(sel); if (el && pos !== null) { el.focus(); el.setSelectionRange(pos, pos); }
      }, 300);
    }
  }, on);
  root.addEventListener('change', e => {
    const f = e.target.dataset.f; if (!f) return;
    if (f === 'node') { st.node = +e.target.value; st.param = ''; st.dev = ''; }
    else if (f === 'hideRef' || f === 'sifNoSil') st[f] = e.target.checked;
    else if (f === 'sevDE') st.sevDE = e.target.checked;
    else st[f] = e.target.value;
    render();
  }, on);
  function setQuery(q) { st.q = q || ''; st.sevDE = false; st.cred = ''; st.sil = ''; st.open.clear(); opts.onQuery?.(st.q); render(); scrollTo(0, 0); }
  render();
  return { setQuery, state: st };
}
