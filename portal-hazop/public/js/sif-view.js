// Pestaña "SIF" de cada unidad: Funciones Instrumentadas de Seguridad armadas desde la SRS y las
// verificaciones SIL cargadas por el administrador, enlazadas con los escenarios HAZOP que protegen.
import { t } from './i18n.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const TAGRE = /\b((?=[A-Z0-9]*[A-Z])[A-Z0-9]{2,4}-[A-Z]{1,6}(?:\/[A-Z]{1,4})?-[\d/]{3,}(?:\s?[A-D](?:\/[A-D])*\b)?)/g;
const tags = s => esc(s).replace(TAGRE, '<span class="tag" data-tag="$1">$1</span>');
const yn = o => !o ? '—' : o.yes ? (o.tag ? `${t('Sí')} · ${tags(o.tag)}` : t('Sí')) : t('No');
const silTxt = s => s.silReq ? `SIL ${s.silReq}` : /a/i.test(s.silSrs || '') ? 'SIL a' : t('Sin SIL');

// ¿El texto (normalizado) de una salvaguarda nombra esta SIF? Mismo interlock (IS-107) y mismo lazo del iniciador (20203)
const sifInText = (f, txtN) => !!f._is && f._loops.length > 0 && txtN.includes('is' + f._is) && f._loops.some(l => txtN.includes(l));

// Une cada SIF con su grupo de equipo, su texto de búsqueda y los escenarios HAZOP que la citan como salvaguarda
export function prepSifs(sif, scenarios, eqType) {
  if (!sif) return null;
  const sgIdx = scenarios.map(s => ({ s, txt: norm(s.cons.flatMap(c => c.sg.map(g => g.text)).join(' ')) }));
  for (const f of sif.sifs) {
    f.description = f.description || '';
    const g = (String(f.service || '').match(/\b[A-Z0-9]{2,4}-[A-Z]{1,4}-\d{3}[A-Z]?\b/) || [])[0] || '';
    f.group = g || t('Otros sistemas');
    f.groupType = g ? eqType(g) : '';
    f.hay = norm([f.key, f.name, f.interlock, f.service, f.description, ...f.initiators, ...f.actions, ...f.safeguards, ...f.sensors.map(x => x.tag), ...f.finals.map(x => x.tag)].join(' '));
    // HAZOP: salvaguarda que nombra el mismo interlock (IS-107) y el mismo lazo del iniciador (20203)
    const is = (String(f.interlock || '').match(/IS-?(\d{2,3})/i) || [])[1];
    const loops = [...new Set([...f.sensors.map(x => x.tag), ...f.initiators].join(' ').match(/(?<!\d)\d{4,5}(?!\d)/g) || [])];
    f._is = is || ''; f._loops = loops;
    f.hazop = is && loops.length ? sgIdx.filter(({ txt }) => sifInText(f, txt)).map(x => x.s) : [];
    f.trip = (f.description.match(/\b[A-Z0-9]{2,4}-[A-Z]{1,3}S[HL]{1,2}-?\d{4,5}/) || [])[0] || loops[0] || '';
  }
  return sif;
}

export function sifTabHTML(sif, st, h) {
  if (!sif) return `<div class="empty">${t('No se pudo cargar la información de SIF de esta unidad.')}</div>`;
  const docs = Object.fromEntries(sif.docs.map(d => [d.id, d]));
  const docLink = (ref, label) => ref && docs[ref.doc] ? `<a class="doclink" href="${esc(h.docUrl(ref.doc, ref.page))}" target="_blank" rel="noopener" title="${esc(docs[ref.doc].number + ' ' + (docs[ref.doc].revision || ''))}">${esc(label)} · ${t('pág. {p}', { p: ref.page })} ↗</a>` : '';
  const docsBar = sif.docs.length ? `<div class="sifdocs"><span class="l">${t('Documentos fuente')}</span>${sif.docs.map(d => `<a class="btn" href="${esc(h.docUrl(d.id, 1))}" target="_blank" rel="noopener" title="${esc(d.title)}">📄 ${d.kind === 'reference' ? esc(d.title) : `${esc(d.kind === 'srs' ? t('SRS') : t('Verificación SIL'))} · ${esc(d.number)}${d.revision ? ' ' + esc(d.revision) : ''}`} ↗</a>`).join('')}</div>` : '';
  if (!sif.sifs.length) return `<div class="card"><h2>${t('Funciones instrumentadas de seguridad (SIF)')}</h2><div class="empty">${t('Aún no se han cargado documentos SIF para esta unidad. El administrador puede cargarlos desde el panel (botón “Documentos SIF”).')}</div>${docsBar}</div>`;

  const withSil = sif.sifs.filter(s => s.silReq), noSil = sif.sifs.filter(s => !s.silReq);
  const q = norm(st.sifq);
  const list = sif.sifs.filter(s => (st.sifNoSil || s.silReq) && (!st.sifSil || String(s.silReq) === st.sifSil) && (!q || s.hay.includes(q) || q.split(/\s+/).every(w => s.hay.includes(w))));

  const head = `<div class="card"><h2>${t('Funciones instrumentadas de seguridad (SIF)')}</h2>
    <div class="meta">${t('Una SIF lleva el proceso a estado seguro cuando un instrumento detecta una condición peligrosa: <b>iniciador</b> (sensor) → <b>lógica de seguridad</b> → <b>elemento final</b> (válvula, bomba, compresor). Toque una SIF para ver cuándo actúa, qué hace, sus bypass y rearme, y de qué escenario HAZOP protege.')}</div>
    <div class="stats"><div class="stat"><b>${withSil.length}</b><span>${t('SIF con SIL requerido')}</span></div>
      ${[3, 2, 1].map(n => withSil.filter(s => s.silReq === n).length ? `<div class="stat" style="box-shadow:inset 4px 0 0 var(--sil${n})"><b>${withSil.filter(s => s.silReq === n).length}</b><span>SIL ${n}</span></div>` : '').join('')}
      <div class="stat"><b>${noSil.length}</b><span>${t('enclavamientos sin SIL requerido')}</span></div></div>
    ${docsBar}</div>`;

  const filters = `<div class="card filters">
    <span class="sgsearch"><label class="l" for="sifq">${t('Buscar SIF')}</label><input type="search" id="sifq" data-sifq value="${esc(st.sifq)}" placeholder="${t('SIF, instrumento, equipo o interlock (ej. LT-20203, IS-001, P-110)')}" autocomplete="off" style="width:340px"></span>
    <span><label class="l">${t('SIL requerido')}</label><select data-f="sifSil"><option value="">${t('Todos')}</option>${[3, 2, 1].filter(n => withSil.some(s => s.silReq === n)).map(n => `<option value="${n}"${st.sifSil === String(n) ? ' selected' : ''}>SIL ${n}</option>`).join('')}</select></span>
    ${noSil.length ? `<label title="${t('Enclavamientos que figuran en la SRS sin SIL requerido (N/A o SIL a): no son SIF acreditadas, pero actúan igual sobre el proceso.')}"><input type="checkbox" data-f="sifNoSil"${st.sifNoSil ? ' checked' : ''}> ${t('Incluir enclavamientos sin SIL requerido ({n})', { n: noSil.length })}</label>` : ''}
    <span style="margin-left:auto"><button class="btn" data-act="sif-expand">${t('Expandir todo')}</button> <button class="btn" data-act="sif-collapse">${t('Contraer')}</button></span></div>`;

  const card = s => {
    const open = st.sifOpen.has(s.key);
    const ini = s.initiators.length ? s.initiators.join(' / ') : s.sensors.map(x => x.tag).join(' / ');
    const act = s.actions.length ? s.actions.join(' + ') : s.finals.map(x => x.tag).join(' + ');
    const summary = ini && act ? `${tags(ini)} <span class="arrow">→</span> ${tags(act)}` : tags(s.description || s.name);
    const subs = [s.tripValue && `${t('Disparo')}: <b>${esc(s.tripValue)}</b>`, s.sensors[0]?.voting && `${t('Votación')} ${esc(s.sensors.map(x => x.voting).filter(Boolean).join(' / '))}`,
      s.bypassMaint && `${t('Bypass')}: ${s.bypassMaint.yes ? t('Sí') : t('No')}`, s.hazop.length && t('Protege {n} causa(s) del HAZOP', { n: s.hazop.length })].filter(Boolean).join(' · ');
    const sens = s.sensors.map(x => `<tr><td>${tags(x.tag)}${x.fromDescription ? ` <small class="meta">(${t('según la descripción')})</small>` : ''}</td><td>${esc(x.type || '—')}</td><td>${esc(x.voting || '—')}</td><td>${esc(x.action || '—')}</td></tr>`).join('');
    const fins = s.finals.map(x => `<tr><td>${tags(x.tag)}${x.group && /configuraci/i.test(x.group) ? `<div class="meta">${esc(x.group)}</div>` : ''}</td><td>${esc(x.type || '—')}</td><td>${esc(x.voting || '—')}</td><td>${esc(x.action || '—')}${x.special ? `<div class="meta">${esc(x.special)}</div>` : ''}</td></tr>`).join('');
    const hz = s.hazop.slice().sort((a, b) => (a.ord || 99) - (b.ord || 99));
    const v = s.ver;
    return `<div class="sc sifcard${open ? ' open' : ''}" data-sif="${esc(s.key)}" data-sil="${s.silReq || 0}">
      <div class="schead"><span class="chev">›</span><div class="grow">
        <div class="lbl">${esc(s.name)}${s.interlock ? ` · ${esc(s.interlock)}` : ''}${s.service ? ` · ${esc(s.service)}` : ''}</div>
        <div class="cause">${summary}</div>
        ${subs ? `<div class="sub">${subs}</div>` : ''}</div>
        <div class="silbadges"><span class="silb${s.silReq ? ' s' + s.silReq : ''}" title="${t('SIL requerido')}">${silTxt(s)}</span>${s.silAchieved ? `<span class="silach" title="${t('SIL alcanzado en la verificación')}">${t('Alcanza SIL {n}', { n: s.silAchieved })}</span>` : ''}</div></div>
      <div class="scbody"><div class="sifgrid">
        <section><h4>${t('Cuándo actúa')}</h4>
          ${s.description ? `<p>${tags(s.description)}</p>` : ''}
          ${sens ? `<table class="sift"><tr><th>${t('Iniciador')}</th><th>${t('Tipo')}</th><th>${t('Votación')}</th><th>${t('Condición')}</th></tr>${sens}</table>` : ''}
          ${s.tripValue ? `<p class="kv"><span>${t('Valor de disparo')}</span><b>${esc(s.tripValue)}</b></p>` : ''}</section>
        <section><h4>${t('Qué hace')}</h4>
          ${fins ? `<table class="sift"><tr><th>${t('Elemento final')}</th><th>${t('Tipo')}</th><th>${t('Votación')}</th><th>${t('Acción')}</th></tr>${fins}</table>` : s.actions.length ? `<ul>${s.actions.map(a => `<li>${tags(a)}</li>`).join('')}</ul>` : `<p class="meta">${t('Ver la descripción de la SIF.')}</p>`}
          ${s.safeState ? `<p class="kv"><span>${t('Estado seguro')}</span><b>${tags(s.safeState)}</b></p>` : ''}</section>
        ${s.srs ? `<section><h4>${t('Operación')}</h4>
          <p class="kv"><span>${t('Bypass de mantenimiento')}</span><b>${yn(s.bypassMaint)}</b></p>
          <p class="kv"><span>${t('Bypass de arranque / operación')}</span><b>${yn(s.bypassStartup)}</b></p>
          <p class="kv"><span>${t('Rearme del enclavamiento')}</span><b>${yn(s.reset)}</b></p>
          <p class="kv"><span>${t('Parada manual')}</span><b>${yn(s.manualStop)}</b></p>
          ${s.protectionMode ? `<p class="kv"><span>${t('Modo de protección')}</span><b>${esc(s.protectionMode)}</b></p>` : ''}
          <p class="meta">${t('Todo bypass requiere autorización según el procedimiento vigente y genera alarma en el DCS.')}</p></section>` : ''}
        <section><h4>${t('De qué protege (HAZOP)')}</h4>
          ${hz.length ? hz.slice(0, 6).map(c => `<div class="sifhz" data-q="${esc(s.trip)}">${h.critBadge(c.critR)}<div><div class="meta">${t('Nodo {n}', { n: c.node })} · ${esc(h.devEs(c.dev))}</div>${esc(h.tx(c.cause))}<div class="meta">${esc(h.tx(c.cons.map(x => x.text).join(' · ')).slice(0, 220))}</div></div></div>`).join('')
            + (s.trip ? `<button class="btn" data-act="sif-hazop" data-q="${esc(s.trip)}">${t('Ver en el HAZOP ({n})', { n: hz.length })}</button>` : '')
            : `<p class="meta">${t('El HAZOP publicado de la unidad no cita esta SIF como salvaguarda (las SIF de paquetes provienen de estudios HAZOP de paquete).')}</p>`}
          ${s.safeguards.length ? `<p class="kv"><span>${t('Otras salvaguardas (SRS)')}</span><b>${s.safeguards.map(tags).join('<br>')}</b></p>` : ''}</section>
        ${v ? `<section><h4>${t('Verificación SIL')}</h4>
          <p class="kv"><span>${t('SIL requerido / alcanzado')}</span><b>SIL ${esc(v.silTarget)} / SIL ${esc(v.silAchieved)}</b></p>
          <p class="kv"><span>${t('Factor de reducción de riesgo (RRF) meta / alcanzado')}</span><b>${esc(v.rrfTarget ?? '—')} / ${esc(v.rrfAchieved ?? '—')}</b></p>
          <p class="kv"><span>${t('PFDavg (probabilidad de fallo en demanda)')}</span><b>${esc(v.pfd || '—')}</b></p>
          ${s.silSrsDiffers ? `<p class="warnbox">${t('La SRS indica {a} y la verificación SIL usa SIL {b} como meta. Prevalece el documento vigente más reciente.', { a: esc(s.silSrsRaw), b: esc(v.silTarget) })}</p>` : ''}</section>` : ''}
        <section><h4>${t('Referencias')}</h4>
          ${s.pids.length ? `<p class="kv"><span>P&ID</span><b>${s.pids.map(esc).join('<br>')}</b></p>` : ''}
          ${s.ceDoc ? `<p class="kv"><span>${t('Matriz causa-efecto')}</span><b>${esc(s.ceDoc)}</b></p>` : ''}
          ${s.logicDoc ? `<p class="kv"><span>${t('Lógica')}</span><b>${esc(s.logicDoc)}</b></p>` : ''}
          ${s.logicSolver ? `<p class="kv"><span>${t('Logic solver')}</span><b>${esc(s.logicSolver)}</b></p>` : ''}
          <div class="doclinks">${[docLink(s.srs, t('SRS')), docLink(v && { doc: v.doc, page: v.page }, t('Verificación SIL')), docLink(s.elementsPage, t('Elementos'))].filter(Boolean).join('')}</div></section>
      </div></div></div>`;
  };

  // Un encabezado por SIF con su código (ej. FCC-27) y, al lado, el equipo que protege
  const body = list.length ? list.map(s =>
    `<div class="devgroup"><span class="gw">${esc(s.key)}</span><span class="en">${esc(s.group)}${s.groupType ? ` · ${esc(s.groupType)}` : ''}</span></div>` + card(s)).join('')
    : `<div class="empty">${t('Ninguna SIF coincide con la búsqueda o los filtros.')}</div>`;
  return head + filters + body;
}
