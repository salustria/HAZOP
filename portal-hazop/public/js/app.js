// Consulta pública: portada de unidades, búsqueda global y visor por unidad
import { createViewer, esc, devEs, fmtRev, critOf, critBadge } from './viewer.js';
import { t, lang, locale, LANGS, setLang } from './i18n.js';
import { tx } from './content-tr.js';

// Textos fijos de la cabecera y selector de idioma
document.documentElement.lang = lang;
document.title = t('Portal HAZOP-SIL · Consulta operativa');
document.querySelector('.brand h1').textContent = t('Portal HAZOP-SIL · Consulta operativa');
document.getElementById('brandSub').textContent = t('Peligros, causas, consecuencias y salvaguardas por unidad');
{ const clr = document.getElementById('clr'); clr.title = t('Limpiar'); clr.setAttribute('aria-label', t('Limpiar búsqueda')); }
{ const a = document.querySelector('.head-link'); a.textContent = t('Administrador'); a.title = t('Acceso solo para administradores'); }
{ const sw = document.getElementById('langsw'); sw.setAttribute('aria-label', t('Idioma'));
  sw.innerHTML = Object.keys(LANGS).map(l => `<button type="button" data-lang="${l}" title="${LANGS[l]}" aria-pressed="${l === lang}" class="${l === lang ? 'on' : ''}">${l.toUpperCase()}</button>`).join('');
  sw.onclick = e => { const b = e.target.closest('[data-lang]'); if (b && b.dataset.lang !== lang) setLang(b.dataset.lang); }; }

const app = document.getElementById('app');
const qInput = document.getElementById('q');
const crumbs = document.getElementById('crumbs');
let units = [], viewer = null, currentDoc = null, homeFilter = { text: '', area: '' };
const unitCache = new Map();   // datos de cada documento HAZOP abierto (unidad o paquete)
let vroot = null;
const closeViewer = () => { vroot?._viewerAbort?.abort(); vroot = null; };

const api = async url => { const r = await fetch(url); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Error ' + r.status); return r.json(); };
const parseHash = () => {
  const [p, qs] = location.hash.replace(/^#/, '').split('?');
  return { parts: (p || '/').split('/').filter(Boolean), params: new URLSearchParams(qs || '') };
};

async function route() {
  const { parts, params } = parseHash();
  if (parts[0] === 'u' && parts[1]) return showUnit(parts[1], parts[2], params);
  if (parts[0] === 'buscar') return showSearch(params.get('q') || '');
  return showHome();
}

async function showHome() {
  closeViewer();
  viewer = null; currentDoc = null;
  crumbs.classList.add('hidden');
  qInput.placeholder = t('Buscar en todas las unidades… ej. P-110, PSV-20201, fire');
  qInput.value = '';
  units = await api('/api/units');
  const areas = [...new Set(units.map(u => u.area).filter(Boolean))].sort();
  const isPub = u => u.published || u.packages.length > 0;
  const pub = units.filter(isPub), docs = units.flatMap(u => [u, ...u.packages]).filter(d => d.published);
  const tot = k => docs.reduce((a, u) => a + (u.stats?.[k] || 0), 0);
  app.innerHTML = `
    <div class="card hero">
      <div><h2>${t('Unidades de proceso')}</h2><div class="meta">${t('Seleccione una unidad para consultar su HAZOP por nodo, por equipo o por nivel de riesgo. No requiere usuario.')}</div>
        <div class="stats"><div class="stat"><b>${pub.length}<span style="font-size:13px;color:var(--muted)"> / ${units.length}</span></b><span>${t('unidades publicadas')}</span></div>
        <div class="stat"><b>${tot('nodes')}</b><span>${t('nodos')}</span></div><div class="stat"><b>${tot('causes').toLocaleString(locale)}</b><span>${t('causas analizadas')}</span></div>
        <div class="stat" style="box-shadow:inset 4px 0 0 var(--r1)"><b>${tot('high')}</b><span>${t('escenarios riesgo 1–2')}</span></div></div></div>
      <div class="filters" style="padding:0">
        <span><label class="l">${t('Filtrar')}</label><input type="search" id="uf" placeholder="${t('Código o nombre de unidad')}" value="${esc(homeFilter.text)}"></span>
        ${areas.length ? `<span><label class="l">${t('Área')}</label><select id="ua"><option value="">${t('Todas')}</option>${areas.map(a => `<option${homeFilter.area === a ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></span>` : ''}
      </div>
    </div>
    <div class="unitgrid" id="grid"></div>`;
  const grid = document.getElementById('grid');
  const draw = () => {
    const ft = homeFilter.text.toLowerCase();
    const list = units.filter(u => (!ft || (u.code + ' ' + u.name).toLowerCase().includes(ft)) && (!homeFilter.area || u.area === homeFilter.area))
      .sort((a, b) => (isPub(b) - isPub(a)) || a.code.localeCompare(b.code));
    grid.innerHTML = list.map(u => isPub(u) ? `
      <div class="unit pub">
        <a class="unit-open" href="#/u/${esc(u.id)}" aria-label="${t('Abrir {u}', { u: esc(u.code) })}"></a>
        <div class="code">${esc(u.code)}</div><div class="name">${esc(u.name)}</div><div class="area">${esc(u.area || '')}</div>
        <div class="foot">${u.published ? `<span class="pill ok">${t('Publicado')}</span><span class="pill">${t('{n} nodos', { n: u.stats.nodes })}</span><span class="pill">${t('{n} causas', { n: u.stats.causes })}</span>` : `<span class="pill">${t('HAZOP principal pendiente de carga')}</span>`}${u.packages.length ? `<span class="pill b">${t('+ {n} paquete(s)', { n: u.packages.length })}</span>` : ''}${u.stats?.high ? `<span class="pill r">${t('{n} riesgo 1–2', { n: u.stats.high })}</span>` : ''}</div>
        ${u.published ? `<div class="area">${esc(fmtRev(u.revision))} · ${t('actualizado {d}', { d: new Date(u.publishedAt).toLocaleDateString(locale) })}</div>` : ''}
        ${u.hasPdf ? `<a class="btn dl" href="/api/units/${encodeURIComponent(u.id)}/pdf" download title="${t('Descargar el documento HAZOP publicado (PDF)')}">⬇ ${t('Descargar')}</a>` : ''}
      </div>` : `
      <div class="unit pending"><div class="code">${esc(u.code)}</div><div class="name">${esc(u.name)}</div><div class="area">${esc(u.area || '')}</div>
        <div class="foot"><span class="pill">${t('HAZOP pendiente de carga')}</span></div></div>`).join('') || `<div class="empty">${t('No hay unidades que coincidan.')}</div>`;
  };
  draw();
  document.getElementById('uf').oninput = e => { homeFilter.text = e.target.value; draw(); };
  const ua = document.getElementById('ua'); if (ua) ua.onchange = e => { homeFilter.area = e.target.value; draw(); };
}

async function showSearch(q) {
  closeViewer();
  viewer = null; currentDoc = null;
  crumbs.classList.remove('hidden');
  crumbs.innerHTML = `<a href="#/">${t('Unidades')}</a> › ${t('Búsqueda global')}`;
  qInput.value = q;
  app.innerHTML = `<div class="empty">${t('Buscando…')}</div>`;
  const { results } = await api('/api/search?q=' + encodeURIComponent(q));
  const byUnit = {};
  results.forEach(r => (byUnit[r.unit] = byUnit[r.unit] || []).push(r));
  app.innerHTML = `<div class="card"><h2>${t('Resultados para “{q}” en todas las unidades', { q: esc(q) })}</h2>
    <div class="meta">${t('{n} causa(s) en {m} unidad(es). Toque un resultado para abrirlo en su unidad.', { n: results.length + (results.length === 300 ? '+' : ''), m: Object.keys(byUnit).length })}</div></div>` +
    (results.length ? Object.entries(byUnit).map(([uid, arr]) => `
      <div class="devgroup"><span class="gw">${esc(arr[0].unitCode)}</span><h3>${esc(arr[0].unitName)}</h3><span class="en">${t('{n} resultado(s)', { n: arr.length })}</span>
        ${[...new Map(arr.map(r => [r.pkg || '', r.pkgCode])).entries()].sort().map(([p, c]) => `<a class="btn" href="#/u/${esc(uid)}${p ? '/' + esc(p) : ''}?q=${encodeURIComponent(q)}">${p ? t('Ver en paquete {c}', { c: esc(c) }) : arr.some(r => r.pkg) ? t('Ver en HAZOP principal') : t('Ver todo en la unidad')}</a>`).join(' ')}</div>
      ${arr.slice(0, 15).map(r => `<a class="sc" data-k="${critOf(r.rs || [])?.k || ''}" style="display:block;text-decoration:none;color:inherit" href="#/u/${esc(uid)}${r.pkg ? '/' + esc(r.pkg) : ''}?q=${encodeURIComponent(q)}">
        <div class="schead"><div class="grow"><div class="lbl">${r.pkg ? `<span class="pill b">${t('Paquete')} ${esc(r.pkgCode)}</span> ` : ''}${esc(devEs(r.dev))} · ${t('Nodo {n}', { n: r.node })} · ${esc(tx(r.nodeName))}</div><div class="cause">${esc(tx(r.cause))}</div></div>
        ${critBadge(critOf(r.rs || []))}</div></a>`).join('')}`).join('')
      : `<div class="empty">${t('Sin coincidencias en las unidades publicadas.')}</div>`);
}

// Selector de documento en una línea: HAZOP principal (botón) o uno de los paquetes (lista). El abierto queda resaltado.
function docBar(u, cur) {
  const d = [u, ...u.packages].find(x => x.id === cur), isPkg = cur !== u.id;
  const short = n => String(n || '').replace(/^PAQUETE\s+(DEL|DE LA|DE)\s+/i, '');
  return `<nav class="docbar" aria-label="${t('Documentos HAZOP de la unidad')}">
    ${u.published ? `<a class="docopt main${isPkg ? '' : ' on'}" href="#/u/${esc(u.id)}"${isPkg ? '' : ' aria-current="page"'}>${t('HAZOP principal')}</a>` : `<span class="docopt off">${t('HAZOP principal pendiente de carga')}</span>`}
    <select class="docopt pkg${isPkg ? ' on' : ''}" data-pkg aria-label="${t('HAZOP de paquetes ({n})', { n: u.packages.length })}">
      ${isPkg ? '' : `<option value="" selected>${t('HAZOP de paquetes ({n})', { n: u.packages.length })}</option>`}
      ${u.packages.map(p => `<option value="${esc(p.id)}"${p.id === cur ? ' selected' : ''}>${esc(p.code)} · ${esc(short(p.name))}</option>`).join('')}</select>
    ${d?.stats ? `<span class="docmeta">${t('{n} nodos', { n: d.stats.nodes })} · ${t('{n} causas', { n: d.stats.causes })} · ${esc(fmtRev(d.revision))}</span>` : ''}
    ${d?.hasPdf ? `<a class="docpdf" href="/api/units/${encodeURIComponent(d.id)}/pdf" download title="${t('Descargar el documento HAZOP publicado (PDF)')}">⬇ PDF</a>` : ''}</nav>`;
}

// #/u/<unidad> = HAZOP principal · #/u/<unidad>/<paquete> = HAZOP del paquete
async function showUnit(uid, pkg, params) {
  let u, id;
  try {
    if (!units.length || currentDoc === null) units = await api('/api/units');
    u = units.find(x => x.id === uid);
    if (!u) throw new Error(t('Unidad no encontrada.'));
    id = pkg || (u.published || !u.packages.length ? uid : u.packages[0].id);   // sin HAZOP principal se abre el primer paquete
    if (!unitCache.has(id)) {
      closeViewer(); viewer = null; currentDoc = null;
      app.innerHTML = `<div class="empty">${t('Cargando HAZOP…')}</div>`;
      unitCache.set(id, await api('/api/units/' + encodeURIComponent(id)));
    }
    // Las SIF son de la unidad y se muestran con su HAZOP principal. Pueden cargarse mientras la página está
    // abierta: se vuelven a pedir al entrar.
    if (id === uid && currentDoc !== id) {
      const sif = await api('/api/units/' + encodeURIComponent(id) + '/sif').catch(() => null);
      const c = unitCache.get(id); if (sif || c.sif === undefined) c.sif = sif;
    }
  } catch (e) { closeViewer(); viewer = null; currentDoc = null; app.innerHTML = `<div class="empty">${esc(e.message)} · <a href="#/">${t('Volver')}</a></div>`; return; }
  // Mientras cargaba se abrió otra página: no se dibuja esta
  const now = parseHash().parts; if (now[0] !== 'u' || now[1] !== uid || (now[2] || '') !== (pkg || '')) return;
  const d = unitCache.get(id), isPkg = id !== uid;
  const q = params.get('q') || '';
  if (currentDoc === id && viewer) { if (q !== viewer.state.q) viewer.setQuery(q); qInput.value = q; return; }
  closeViewer();
  currentDoc = id;
  const base = `#/u/${uid}${isPkg ? '/' + id : ''}`;
  crumbs.classList.remove('hidden');
  crumbs.innerHTML = `<a href="#/">${t('Unidades')}</a> › ${isPkg ? `<a href="#/u/${esc(uid)}">${esc(u.code)}</a> › ${t('Paquete')} ` : ''}<b>${esc(d.unit.code)}</b> ${esc(d.unit.name)} <span class="doc">· ${esc(d.unit.docTitle || '')} · ${esc(fmtRev(d.unit.revision))}</span>`;
  qInput.placeholder = t('Buscar en {u}… equipo, instrumento o texto', { u: d.unit.code });
  qInput.value = q;
  app.innerHTML = `${u.packages.length ? docBar(u, id) : ''}<div></div>`;
  vroot = app.lastElementChild;
  const sel = app.querySelector('[data-pkg]'); if (sel) sel.onchange = () => { if (sel.value) location.hash = `#/u/${uid}/${sel.value}`; };
  viewer = createViewer(vroot, structuredClone({ nodes: d.nodes, scenarios: d.scenarios, equipment: d.equipment, ...(isPkg ? {} : { sif: d.sif }) }), {
    sifDocUrl: (doc, page) => `/api/units/${encodeURIComponent(uid)}/sif/docs/${encodeURIComponent(doc)}#page=${page || 1}`,
    initial: { q, node: +params.get('node') || undefined },
    unit: isPkg ? { ...d.unit, code: `${u.code} · ${d.unit.code}` } : d.unit,
    onQuery: v => { qInput.value = v; history.replaceState(null, '', `${base}${v ? '?q=' + encodeURIComponent(v) : ''}`); },
    onQueryCleared: () => { qInput.value = ''; history.replaceState(null, '', base); },
  });
}

let tmr;
qInput.addEventListener('input', () => {
  clearTimeout(tmr);
  tmr = setTimeout(() => {
    const v = qInput.value.trim();
    if (viewer) viewer.setQuery(v);
    else if (v.length >= 2) location.hash = '#/buscar?q=' + encodeURIComponent(v);
  }, 300);
});
document.getElementById('clr').onclick = () => { qInput.value = ''; if (viewer) viewer.setQuery(''); else location.hash = '#/'; };
window.addEventListener('hashchange', route);
route();
