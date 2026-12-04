// Pestaña "Notas HAZOP": todas las notas del equipo HAZOP (columna NOTES de la hoja de trabajo) asociadas a su nodo.
// Una misma nota suele repetirse en varias causas del nodo: se muestra una vez, con las causas a las que aplica.
import { t, locale } from './i18n.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const key = s => String(s || '').replace(/\s+/g, ' ').trim();

// [{ node, text, causes: [escenario…], pages: [n…] }] ordenadas por nodo y por aparición en el estudio
export function prepNotes(S) {
  const map = new Map();
  for (const s of S) {
    const text = key(s.notes); if (!text) continue;
    const k = s.node + '|' + text;
    const n = map.get(k) || map.set(k, { node: s.node, text, causes: [], first: s.page ?? 0 }).get(k);
    n.causes.push(s);
  }
  const list = [...map.values()];
  list.forEach(n => { n.pages = [...new Set(n.causes.map(s => s.page).filter(p => p != null))].sort((a, b) => a - b); });
  return list.sort((a, b) => a.node - b.node || a.first - b.first);
}

// Notas visibles según los filtros (nodo y texto; el texto busca en la nota original y en su traducción)
export function filterNotes(list, st, tx) {
  const words = fold(st.noteq).split(/\s+/).filter(w => w.length >= 2);
  return list.filter(n => (!st.nnode || n.node === +st.nnode)
    && (!words.length || words.every(w => { const hay = fold(n.text + ' ' + tx(n.text)); return hay.includes(w) || hay.replace(/[^a-z0-9]/g, '').includes(w.replace(/[^a-z0-9]/g, '')); })));
}

export function notesTabHTML(list, st, h) {
  const { nodes, nodeById, tx, devEs } = h;
  const shown = filterNotes(list, st, tx);
  const words = st.noteq.trim().split(/\s+/).filter(w => w.length >= 2).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const mark = s => words.length ? esc(s).replace(new RegExp('(' + words.join('|') + ')(?![^<]*>)', 'gi'), '<mark>$1</mark>') : esc(s);
  const perNode = new Map(); shown.forEach(n => perNode.set(n.node, (perNode.get(n.node) || 0) + 1));
  const nodesWith = new Set(list.map(n => n.node));
  let rows = '', i = 0, last = null;
  for (const n of shown) {
    i++;
    const nd = nodeById[n.node];
    const nodeCell = n.node !== last ? `<td class="nt-node" rowspan="${perNode.get(n.node)}"><button class="nt-nodebtn" data-node="${n.node}" title="${t('Ver el nodo')}">${t('Nodo {n}', { n: n.node })}</button><div>${esc(tx(nd?.name || ''))}</div><small>${t('{n} nota(s)', { n: perNode.get(n.node) })}</small></td>` : '';
    last = n.node;
    const causes = n.causes.map(s => `<li><a href="#" data-act="note-cause" data-sid="${s.id}" title="${t('Abrir la causa en la vista del nodo')}"><b>${esc(devEs(s.dev))}</b> · ${esc(tx(s.cause))}</a></li>`).join('');
    rows += `<tr>${nodeCell}<td class="nt-n">${i}</td><td class="nt-text">${mark(tx(n.text))}${tx(n.text) !== n.text ? `<div class="nt-orig">${mark(n.text)}</div>` : ''}</td>
      <td class="nt-causes"><details${n.causes.length <= 2 ? ' open' : ''}><summary>${t('{n} causa(s)', { n: n.causes.length })}</summary><ul>${causes}</ul></details></td><td class="nt-pg">${n.pages.join(', ')}</td></tr>`;
  }
  return `<div class="card cardhead"><div><h2>${t('Notas del equipo HAZOP')}</h2>
      <div class="meta">${t('Notas registradas por el equipo HAZOP en la hoja de trabajo (columna NOTES), asociadas a su nodo. Cuando una nota se repite en varias causas del mismo nodo se muestra una sola vez, con las causas a las que aplica.')}</div>
      <div class="stats"><div class="stat"><b>${list.length}</b><span>${t('notas')}</span></div><div class="stat"><b>${nodesWith.size}</b><span>${t('nodos con notas')}</span></div><div class="stat"><b>${list.reduce((a, n) => a + n.causes.length, 0)}</b><span>${t('causas con nota')}</span></div></div></div>
      <button class="btn primary" data-act="notes-xlsx"${shown.length ? '' : ' disabled'} title="${t('Descarga en Excel las notas mostradas')}">⬇ ${t('Exportar a Excel ({n})', { n: shown.length })}</button></div>
    <div class="card filters">
      <span><label class="l">${t('Nodo')}</label><select data-f="nnode"><option value="">${t('Todos')}</option>${nodes.filter(n => nodesWith.has(n.id)).map(n => `<option value="${n.id}"${String(n.id) === String(st.nnode) ? ' selected' : ''}>${t('Nodo {n}', { n: n.id })} · ${esc(tx(n.name))}</option>`).join('')}</select></span>
      <span class="sgsearch"><label class="l" for="noteq">${t('Buscar en notas')}</label><input type="search" id="noteq" data-noteq value="${esc(st.noteq)}" placeholder="${t('ej. SIL, PSV, recomendación')}" autocomplete="off"></span>
      <span class="meta">${t('{n} de {m} notas', { n: shown.length, m: list.length })}</span></div>
    ${shown.length ? `<div class="card nt-wrap"><table class="nt"><thead><tr><th>${t('Nodo')}</th><th>N°</th><th>${t('Nota del equipo HAZOP')}</th><th>${t('Aplica a')}</th><th>${t('Pág. HAZOP')}</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="empty">${list.length ? t('Ninguna nota cumple los filtros.') : t('El estudio no tiene notas del equipo HAZOP.')}</div>`}`;
}

// Excel: una fila por nota, con su nodo, las causas a las que aplica y las páginas del estudio
export async function exportNotesXlsx(list, h, info = {}) {
  const { buildXlsx, downloadBlob, XS } = await import('./xlsx.js');
  const { nodeById, tx, devEs } = h;
  const u = info.unit || {};
  const COLS = [[t('Nodo'), 7], [t('Nombre del nodo'), 30], ['N°', 5], [t('Nota del equipo HAZOP'), 70], [t('Causas a las que aplica'), 60], [t('Pág. HAZOP'), 10]];
  const rows = [], merges = [], heights = [];
  const full = (r, v, s, ht) => { rows[r] = [{ v, s }, ...COLS.slice(1).map(() => ({ v: null, s }))]; merges.push([r, 0, r, COLS.length - 1]); heights[r] = ht; };
  const lines = (txt, w) => String(txt ?? '').split('\n').reduce((a, p) => a + Math.max(1, Math.ceil(p.length / (w * 1.05))), 0);
  let r = 0;
  full(r++, `${t('Notas del equipo HAZOP')}${u.code ? ' — ' + u.code + (u.name ? ' ' + u.name : '') : ''}`, XS.TITLE, 22);
  full(r++, [u.docTitle, u.revision].filter(Boolean).join(' · ') || t('Estudio HAZOP-SIL'), XS.META, 14);
  if (info.filters) full(r++, t('Filtros aplicados: {f}', { f: info.filters }), XS.META, 14);
  full(r++, t('{n} nota(s) · exportado el {d} · Fuente: portal de consulta HAZOP (no reemplaza al documento controlado)', { n: list.length, d: new Date().toLocaleString(locale) }), XS.META, 14);
  r++;
  rows[r] = COLS.map(([hd]) => ({ v: hd, s: XS.HEAD })); heights[r] = 20; r++;
  list.forEach((n, i) => {
    const causes = n.causes.map(s => `• ${devEs(s.dev)}: ${tx(s.cause)}`).join('\n');
    const note = tx(n.text) !== n.text ? `${tx(n.text)}\n(${n.text})` : n.text;
    rows[r] = [{ v: n.node, s: XS.BODYC }, { v: tx(nodeById[n.node]?.name || ''), s: XS.BODY }, { v: i + 1, s: XS.BODYC }, { v: note, s: XS.BODY }, { v: causes, s: XS.BODY }, { v: n.pages.join(', '), s: XS.BODYC }];
    heights[r] = Math.max(17, Math.max(lines(note, 70), lines(causes, 60), lines(rows[r][1].v, 30)) * 13 + 4);
    r++;
  });
  const blob = buildXlsx([{ name: t('Notas HAZOP'), rows, merges, heights, cols: COLS.map(c => c[1]) }]);
  downloadBlob(blob, `HAZOP_${(u.code || 'unidad').replace(/[^\w.-]+/g, '-')}_notas_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
