// Exportación a Excel de los escenarios filtrados, con el formato de la hoja de trabajo HAZOP del PDF
// (GUIDEWORD · DEVIATION · CAUSES · A1 · CONSEQUENCES · CAT · SEVERITY · SAFEGUARDS · A2 · LIKELIHOOD · RISK · REF# · NOTES).
import { buildXlsx, downloadBlob, XS } from './xlsx.js';
import { RMX, cellK, kLabel, gwL, CAT, devEs, paramEs } from './viewer.js';
import { t, lang, locale } from './i18n.js';
// Encabezado: en español "Causa\n(CAUSES)"; en inglés solo el nombre de la hoja original
const H = (es, orig) => lang === 'en' ? orig : `${es}\n(${orig})`;

const KSTYLE = { r: XS.RED, o: XS.ORG, g: XS.GRN };
// [encabezado, ancho (caracteres)]
const COLS = [
  [t('Nodo'), 6], [H('Palabra guía', 'GUIDEWORD'), 11], [H('Desviación', 'DEVIATION'), 18], [H('Causa', 'CAUSES'), 36], ['A1', 5],
  [H('Consecuencia', 'CONSEQUENCES'), 42], ['CAT', 7], [H('Sev.', 'SEVERITY'), 9], [H('Salvaguarda', 'SAFEGUARDS'), 40], ['A2', 6],
  [H('Prob.', 'LIKELIHOOD'), 11], [H('Riesgo', 'RISK'), 8], [t('Nivel de riesgo\n(matriz)'), 13], [H('Recomendaciones', 'RECOMMENDATIONS'), 28], [H('Notas', 'NOTES'), 36], [t('Pág.\nHAZOP'), 7],
];
const C = Object.fromEntries(['node', 'gw', 'dev', 'cause', 'a1', 'cons', 'cat', 'sev', 'sg', 'a2', 'lik', 'risk', 'level', 'recs', 'notes', 'page'].map((k, i) => [k, i]));
const NC = COLS.length;
const LINE = 13; // alto (pt) de una línea de texto en Calibri 10

// Líneas estimadas que ocupa un texto en una columna de ancho w (caracteres)
const lines = (txt, w) => String(txt ?? '').split('\n').reduce((a, p) => a + Math.max(1, Math.ceil(p.length / Math.max(1, w * 1.05))), 0);
const credit = a => { const v = String(a ?? '').trim(); return !v || v === '-' ? t('No acred.') : v; };

function hazopSheet(list, nodeById, meta, X = x => x) {
  const rows = [], merges = [], heights = [];
  const put = (r, c, v, s) => { (rows[r] = rows[r] || [])[c] = { v, s }; };
  const block = (r1, r2, c, v, s) => { for (let r = r1; r <= r2; r++) put(r, c, r === r1 ? v : null, s); if (r2 > r1) merges.push([r1, c, r2, c]); };
  // Asegura que el texto de un bloque combinado (r1..r2) quepa repartiendo alto extra entre sus filas
  const fit = (r1, r2, need) => { const have = heights.slice(r1, r2 + 1).reduce((a, h) => a + h, 0); if (need > have) { const add = (need - have) / (r2 - r1 + 1); for (let r = r1; r <= r2; r++) heights[r] += add; } };
  const full = (r, v, s, h) => { put(r, 0, v, s); for (let c = 1; c < NC; c++) put(r, c, null, s); merges.push([r, 0, r, NC - 1]); heights[r] = h; };

  let r = 0;
  full(r++, meta.title, XS.TITLE, 22);
  for (const m of meta.lines) full(r++, m, XS.META, 14);
  r++;

  const byNode = new Map();
  list.forEach(s => { if (!byNode.has(s.node)) byNode.set(s.node, []); byNode.get(s.node).push(s); });
  for (const [nid, arr] of [...byNode.entries()].sort((a, b) => a[0] - b[0])) {
    const n = nodeById[nid];
    full(r++, `${t('NODO')} ${nid} · ${X(n?.name || '')}${n?.drawings?.length ? '   ·   P&ID: ' + n.drawings.join(', ') : ''}   ·   ${t('{n} causa(s)', { n: arr.length })}`, XS.NODE, 20);
    COLS.forEach(([h], c) => put(r, c, h, XS.HEAD)); heights[r] = 30; r++;

    for (const s of arr) {
      const cons = s.cons.length ? s.cons : [{ text: '', sg: [] }];
      const r0 = r;
      for (const c of cons) {
        const sgs = c.sg.length ? c.sg : [null];
        const c0 = r;
        for (const g of sgs) {
          put(r, C.sg, g ? X(g.text) : '', XS.BODY);
          put(r, C.a2, g ? credit(g.a2) : '', XS.BODYC);
          heights[r] = Math.max(LINE + 4, lines(g ? X(g.text) : '', COLS[C.sg][1]) * LINE + 4);
          r++;
        }
        const c1 = r - 1, risk = +c.risk, k = risk >= 1 && risk <= 5 ? cellK(c) : null;
        block(c0, c1, C.cons, X(c.text), XS.BODY);
        block(c0, c1, C.cat, c.cat || '', XS.BODYC);
        block(c0, c1, C.sev, c.sev || '', XS.BODYC);
        block(c0, c1, C.lik, c.lik ? +c.lik || c.lik : '', XS.BODYC);
        block(c0, c1, C.risk, k ? risk : (c.risk || ''), k ? KSTYLE[k] : XS.BODYC);
        block(c0, c1, C.level, k ? kLabel(k, true) : '', k ? KSTYLE[k] : XS.BODYC);
        fit(c0, c1, lines(X(c.text), COLS[C.cons][1]) * LINE + 4);
      }
      const r1 = r - 1;
      const gw = !s.gw ? '' : lang === 'en' ? s.gw : `${gwL(s.gw)}\n(${s.gw})`;
      const dev = lang === 'en' ? `${s.dev}${s.param ? '\n(' + s.param + ')' : ''}` : `${devEs(s.dev)}\n(${s.dev}${s.param ? ' · ' + paramEs(s.param) : ''})`;
      block(r0, r1, C.node, s.node, XS.BODYC);
      block(r0, r1, C.gw, gw, XS.BODYC);
      block(r0, r1, C.dev, dev, XS.BODY);
      block(r0, r1, C.cause, X(s.cause), XS.BODY);
      block(r0, r1, C.a1, s.a1 || '', XS.BODYC);
      block(r0, r1, C.recs, X(s.recs || ''), XS.BODY);
      block(r0, r1, C.notes, X(s.notes || ''), XS.BODY);
      block(r0, r1, C.page, s.page || '', XS.BODYC);
      fit(r0, r1, Math.max(...[[C.cause, X(s.cause)], [C.dev, dev], [C.notes, X(s.notes)], [C.recs, X(s.recs)]].map(([ci, t]) => lines(t, COLS[ci][1]))) * LINE + 4);
    }
    r++; // separación entre tablas de nodos
  }
  if (!list.length) full(r++, t('Ninguna causa cumple los filtros seleccionados.'), XS.META, 16);
  return { name: t('Hoja HAZOP'), rows, merges, heights, cols: COLS.map(c => c[1]) };
}

function matrixSheet() {
  const rows = [], merges = [], heights = [];
  rows[0] = [{ v: t('Matriz de Tolerabilidad de Riesgos'), s: XS.TITLE }]; heights[0] = 22;
  rows[2] = [{ v: t('Probabilidad (Likelihood)'), s: XS.AXIS }, { v: t('Frecuencia (ev/año)'), s: XS.AXIS }, { v: t('Severidad'), s: XS.AXIS }, null, null, null, null];
  merges.push([2, 2, 2, 6]); heights[2] = 18;
  RMX.forEach(([f, row], i) => {
    rows[3 + i] = [{ v: i + 1, s: XS.AXIS }, { v: f, s: XS.AXIS },
      ...row.map(([r, t, k]) => ({ v: `${r}\n${t}`, s: KSTYLE[k] }))];
    heights[3 + i] = 34;
  });
  rows[9] = [null, null, ...['A', 'B', 'C', 'D', 'E'].map(v => ({ v, s: XS.AXIS }))]; heights[9] = 18;
  const leg = [[t('Riesgo alto'), XS.RED, t('Niveles 1–2 (celdas rojas)')], [t('Riesgo medio'), XS.ORG, t('Nivel 3 y celdas naranjas')], [t('Riesgo bajo'), XS.GRN, t('Niveles 4–5 (celdas verdes)')]];
  leg.forEach(([t, s, d], i) => { rows[11 + i] = [null, null, { v: t, s }, { v: d, s: XS.DEF }]; heights[11 + i] = 18; });
  rows[15] = [{ v: t('Número = nivel de riesgo (1 = mayor riesgo). Texto = requisito de integridad (NR · SIL a · SIL 1–3 · NS). Severidad A = menos severa … E = más severa.'), s: XS.META }];
  merges.push([15, 0, 15, 8]);
  return { name: t('Matriz de riesgos'), rows, merges, heights, cols: [14, 16, 14, 14, 14, 14, 14], landscape: false };
}

function legendSheet() {
  const rows = [[{ v: t('Leyenda'), s: XS.TITLE }], []];
  const add = (a, b) => rows.push([{ v: a, s: XS.BOLD }, { v: b, s: XS.DEF }]);
  Object.entries(CAT).forEach(([k, v]) => add(k, v));
  add('A1', t('Frecuencia de la causa sin salvaguardas (columna A1 del estudio). Es el punto de partida de la probabilidad'));
  add('A2', t('Crédito asignado a la salvaguarda: 1 / 2 / 3, SIF = función instrumentada de seguridad, No acred. = sin crédito (p. ej. alarmas)'));
  add(t('Severidad'), t('A = menos severa … E = más severa (ver matriz)'));
  add(t('Probabilidad'), t('1–6: número menor = más probable (1 ≈ 10⁻¹ ev/año … 6 ≈ 10⁻⁶ ev/año)'));
  add(t('Probabilidad = A1 + créditos A2'), t('Cada punto de crédito hace el escenario 10 veces menos frecuente. Máximo 6. Las SIF no suman crédito: se evalúan con su nivel SIL'));
  add(t('Riesgo'), t('1 = mayor riesgo … 5 = menor riesgo; color según la celda de la matriz'));
  rows.push([], [{ v: t('Herramienta de consulta derivada del estudio HAZOP-SIL. No reemplaza al documento controlado. Verifique en la página indicada de la hoja HAZOP ante cualquier duda.'), s: XS.META }]);
  return { name: t('Leyenda'), rows, cols: [16, 110], landscape: false };
}

// list: escenarios ya filtrados · nodeById · info: { unit, filters, view }
export function exportHazopXlsx(list, nodeById, info = {}) {
  const u = info.unit || {};
  const now = new Date();
  const meta = {
    title: `${info.view || t('Escenarios HAZOP')}${u.code ? ' — ' + u.code + (u.name ? ' ' + u.name : '') : ''}`,
    lines: [
      [u.docTitle, u.revision].filter(Boolean).join(' · ') || t('Estudio HAZOP-SIL'),
      t('Filtros aplicados: {f}', { f: info.filters || t('ninguno') }),
      t('{n} causa(s) · exportado el {d} · Fuente: portal de consulta HAZOP (no reemplaza al documento controlado)', { n: list.length, d: now.toLocaleString(locale) }),
    ],
  };
  const blob = buildXlsx([hazopSheet(list, nodeById, meta, info.tx), matrixSheet(), legendSheet()]);
  const stamp = now.toISOString().slice(0, 10);
  downloadBlob(blob, `HAZOP_${(u.code || 'unidad').replace(/[^\w.-]+/g, '-')}_${(info.slug || 'export')}_${stamp}.xlsx`);
}
