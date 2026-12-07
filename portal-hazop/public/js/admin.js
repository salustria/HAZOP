// Panel de administración: login, unidades, carga de PDF, revisión y publicación
import { createViewer, esc, fmtRev } from './viewer.js';

const $ = id => document.getElementById(id);
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'hazop-admin' };
async function api(url, opts = {}) {
  const r = await fetch(url, { credentials: 'same-origin', ...opts, headers: { ...(opts.body instanceof FormData ? { 'X-Requested-With': 'hazop-admin' } : H), ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.endsWith('/login')) { showLogin(); throw new Error('Sesión expirada'); }
  if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
  return j;
}
const fmtDate = s => s ? new Date(s).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }) : '—';
let units = [], previewUnit = null;

// ---------- sesión ----------
function showLogin() { $('loginView').classList.remove('hidden'); ['panel', 'who', 'adminTabs', 'previewWrap'].forEach(i => $(i).classList.add('hidden')); }
function showPanel(me) {
  $('loginView').classList.add('hidden'); $('panel').classList.remove('hidden'); $('who').classList.remove('hidden'); $('adminTabs').classList.remove('hidden');
  $('whoName').textContent = '👤 ' + me.name; loadUnits();
}
$('loginForm').onsubmit = async e => {
  e.preventDefault(); $('loginMsg').textContent = '';
  try { showPanel(await api('/api/login', { method: 'POST', body: JSON.stringify({ user: $('lu').value, password: $('lp').value }) })); $('lp').value = ''; }
  catch (err) { $('loginMsg').textContent = err.message; }
};
$('logout').onclick = async () => { await api('/api/logout', { method: 'POST' }); showLogin(); };
document.querySelectorAll('#adminTabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('#adminTabs button').forEach(x => x.classList.toggle('on', x === b));
  $('tab-units').classList.toggle('hidden', b.dataset.tab !== 'units'); $('tab-audit').classList.toggle('hidden', b.dataset.tab !== 'audit');
  if (b.dataset.tab === 'audit') loadAudit();
});

// ---------- unidades ----------
async function loadUnits() { units = await api('/api/admin/units'); drawUnits(); }
function status(u) {
  const s = [];
  if (u.published) s.push('<span class="pill ok">Publicado</span>');
  if (u.draft) s.push(`<span class="pill w">Borrador por revisar</span>`);
  if (!u.published && !u.draft) s.push('<span class="pill">Sin HAZOP</span>');
  return s.join(' ');
}
function drawUnits() {
  const tops = units.filter(u => !u.parent);
  const pub = tops.filter(u => u.published).length, dr = units.filter(u => u.draft).length, npk = units.length - tops.length;
  $('kpis').innerHTML = `<div class="stat"><b>${tops.length}</b><span>unidades registradas</span></div>
    <div class="stat" style="box-shadow:inset 4px 0 0 var(--ok)"><b>${pub}</b><span>publicadas</span></div>
    <div class="stat" style="box-shadow:inset 4px 0 0 var(--warn)"><b>${dr}</b><span>borradores por revisar</span></div>
    <div class="stat"><b>${tops.length - pub}</b><span>sin publicar</span></div>
    <div class="stat" style="box-shadow:inset 4px 0 0 #2f5f9e"><b>${npk}</b><span>HAZOP de paquetes</span></div>`;
  const t = $('filter').value.toLowerCase(), sf = $('statusFilter').value;
  // Cada paquete va debajo de su unidad
  const list = tops.flatMap(u => [u, ...units.filter(p => p.parent === u.id)]).filter(u => (!t || (u.code + ' ' + u.name + ' ' + u.area).toLowerCase().includes(t)) &&
    (!sf || (sf === 'pub' && u.published) || (sf === 'draft' && u.draft) || (sf === 'none' && !u.published && !u.draft)));
  $('rows').innerHTML = list.map(u => {
    const p = u.published, d = u.draft;
    const k = u.parent && units.find(x => x.id === u.parent);   // unidad a la que pertenece el paquete
    return `<tr${k ? ' class="pkgrow"' : ''}>
      <td><b style="font-family:ui-monospace,Consolas,monospace">${k ? '↳ ' : ''}${esc(u.code)}</b>${k ? `<div><span class="pill b" title="Paquete de ${esc(k.code)}">Paquete</span></div>` : ''}</td>
      <td>${esc(u.name)}${d ? `<div class="meta">Borrador: ${esc(d.original)} · ${fmtDate(d.at)} · ${d.stats.causes} causas${d.warnings?.length ? ` · <b style="color:var(--warn)">${d.warnings.length} advertencia(s)</b>` : ''}</div>` : ''}</td>
      <td class="hide-m">${esc(u.area || '')}</td>
      <td>${status(u)}</td>
      <td class="hide-m">${p ? `${esc(fmtRev(p.revision))}<div class="meta">${fmtDate(p.at)} · ${esc(p.publishedBy)}</div>` : '—'}</td>
      <td class="hide-m">${p ? `${p.stats.nodes} nodos · ${p.stats.causes} causas` : '—'}</td>
      <td><div class="actions">
        ${d ? `<button class="btn" data-a="preview" data-id="${u.id}">Revisar borrador</button><button class="btn primary" data-a="publish" data-id="${u.id}">Publicar</button><button class="btn" data-a="discard" data-id="${u.id}">Descartar</button>`
            : `<button class="btn primary" data-a="upload" data-id="${u.id}">${p ? 'Cargar nueva revisión' : 'Cargar PDF'}</button>`}
        ${p ? `<a class="btn" href="./#/u/${k ? esc(k.id) + '/' : ''}${esc(u.id)}" target="_blank">Ver</a><button class="btn" data-a="unpublish" data-id="${u.id}">Retirar</button>` : ''}
        ${k ? '' : `<button class="btn" data-a="pkgs" data-id="${u.id}" title="Cargar el HAZOP de los paquetes de esta unidad. No reemplaza al HAZOP principal">+ Paquetes</button>
        <button class="btn" data-a="sif" data-id="${u.id}" title="Cargar la SRS y las verificaciones SIL de la unidad (pestaña SIF de la consulta)">Documentos SIF</button>`}
        <button class="btn danger" data-a="delete" data-id="${u.id}" title="${k ? 'Eliminar paquete' : 'Eliminar unidad'}">🗑</button>
      </div></td></tr>`;
  }).join('') || `<tr><td colspan="7" class="empty">${units.length ? 'Ninguna unidad coincide con el filtro.' : 'Aún no hay unidades. Use “+ Nueva unidad” o “Importar lista de unidades”.'}</td></tr>`;
}
$('filter').oninput = drawUnits; $('statusFilter').onchange = drawUnits;
$('rows').onclick = async e => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const u = units.find(x => x.id === b.dataset.id);
  try {
    switch (b.dataset.a) {
      case 'upload': return uploadModal(u);
      case 'pkgs': return packagesModal(u);
      case 'sif': return sifModal(u);
      case 'preview': return openPreview(u);
      case 'publish': if (await confirmBox(`¿Publicar el HAZOP de ${u.code}?`, `Quedará visible para todo el personal en la consulta operativa${u.published ? ' y reemplazará la revisión publicada actualmente' : ''}.`, 'Publicar')) { await api(`/api/admin/units/${u.id}/publish`, { method: 'POST' }); await loadUnits(); } break;
      case 'discard': if (await confirmBox('¿Descartar el borrador?', 'El borrador y su PDF se eliminan. Lo publicado no cambia.', 'Descartar')) { await api(`/api/admin/units/${u.id}/discard`, { method: 'POST' }); await loadUnits(); } break;
      case 'unpublish': if (await confirmBox(`¿Retirar ${u.code} de la consulta?`, 'Los operadores dejarán de verlo hasta que publique otra versión.', 'Retirar')) { await api(`/api/admin/units/${u.id}/unpublish`, { method: 'POST' }); await loadUnits(); } break;
      case 'delete': if (await confirmBox(`¿Eliminar ${u.parent ? 'el paquete' : 'la unidad'} ${u.code}?`, `Se elimina del catálogo y de la consulta, con sus PDF e historial${units.some(p => p.parent === u.id) ? ' y todos sus paquetes' : ''}. No se puede deshacer.`, 'Eliminar')) { await api(`/api/admin/units/${u.id}`, { method: 'DELETE' }); await loadUnits(); } break;
    }
  } catch (err) { alertBox('No se pudo completar la acción', err.message); }
};

// ---------- modales ----------
const modal = $('modal');
const closeModal = () => { modal.classList.add('hidden'); modal.innerHTML = ''; };
function openModal(html) { modal.innerHTML = `<div class="modal">${html}</div>`; modal.classList.remove('hidden'); return modal.firstElementChild; }
modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
function confirmBox(title, text, ok) {
  return new Promise(res => {
    const m = openModal(`<h3>${esc(title)}</h3><p class="meta">${esc(text)}</p><div class="toolbar" style="justify-content:flex-end;margin:16px 0 0"><button class="btn" data-x>Cancelar</button><button class="btn primary" data-ok>${esc(ok)}</button></div>`);
    m.querySelector('[data-x]').onclick = () => { closeModal(); res(false); };
    m.querySelector('[data-ok]').onclick = () => { closeModal(); res(true); };
  });
}
function alertBox(title, text) { const m = openModal(`<h3>${esc(title)}</h3><p class="meta">${esc(text)}</p><div class="toolbar" style="justify-content:flex-end;margin:16px 0 0"><button class="btn primary" data-x>Aceptar</button></div>`); m.querySelector('[data-x]').onclick = closeModal; }

$('newBtn').onclick = () => {
  const m = openModal(`<h3>Nueva unidad</h3><p class="meta">Registre la unidad; luego podrá cargar su PDF HAZOP.</p>
    <form id="nu"><div class="field"><label>Código</label><input name="code" required maxlength="20" placeholder="ej. FCC"></div>
    <div class="field"><label>Nombre</label><input name="name" required maxlength="120" placeholder="ej. Craqueo Catalítico Fluidizado"></div>
    <div class="field"><label>Área / Jefatura (opcional)</label><input name="area" maxlength="60" placeholder="ej. Conversión"></div>
    <div class="msg err" id="nuMsg"></div>
    <div class="toolbar" style="justify-content:flex-end;margin:6px 0 0"><button type="button" class="btn" data-x>Cancelar</button><button class="btn primary">Crear unidad</button></div></form>`);
  m.querySelector('[data-x]').onclick = closeModal;
  m.querySelector('#nu').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    try { await api('/api/admin/units', { method: 'POST', body: JSON.stringify(Object.fromEntries(f)) }); closeModal(); loadUnits(); }
    catch (err) { m.querySelector('#nuMsg').textContent = err.message; }
  };
};

$('bulkBtn').onclick = () => {
  const m = openModal(`<h3>Importar lista de unidades</h3><p class="meta">Pegue una unidad por línea con el formato <b>CÓDIGO; Nombre; Área</b> (puede copiarlo desde Excel, con tabulaciones o punto y coma). Las unidades que ya existen se omiten.</p>
    <textarea id="bulkTxt" rows="10" style="width:100%;font-family:ui-monospace,Consolas,monospace" placeholder="FCC; Craqueo Catalítico Fluidizado; Conversión&#10;HTF; Hidrotratamiento; Hidroprocesos"></textarea>
    <div class="msg" id="bulkMsg"></div>
    <div class="toolbar" style="justify-content:flex-end;margin:10px 0 0"><button class="btn" data-x>Cerrar</button><button class="btn primary" id="bulkGo">Importar</button></div>`);
  m.querySelector('[data-x]').onclick = closeModal;
  m.querySelector('#bulkGo').onclick = async () => {
    const lines = m.querySelector('#bulkTxt').value.split('\n').map(l => l.split(/\t|;/).map(x => x.trim())).filter(l => l[0]);
    let ok = 0, skip = 0;
    for (const [code, name, area] of lines) { try { await api('/api/admin/units', { method: 'POST', body: JSON.stringify({ code, name: name || code, area }) }); ok++; } catch { skip++; } }
    m.querySelector('#bulkMsg').className = 'msg ok'; m.querySelector('#bulkMsg').textContent = `${ok} unidad(es) creadas, ${skip} omitidas.`;
    loadUnits();
  };
};

// ---------- documentos SIF ----------
// SRS (hojas por SIF) y Verificación SIL (resúmenes del Anexo I). Se procesan y quedan visibles de inmediato.
async function sifModal(u) {
  const m = openModal(`<h3>Documentos SIF · ${esc(u.code)}</h3>
    <p class="meta">Arman la pestaña <b>Funciones instrumentadas de seguridad</b> de la unidad y aparecen en “Documentos fuente”.</p>
    <ul class="meta" style="margin:4px 0 8px;padding-left:18px">
      <li><b>SRS</b> de las SIF (hojas “3.1 Tag de la SIF … 8.8”) y <b>Verificaciones SIL</b> (resúmenes “SIL Meta / RRF Alcanzado”): se extraen las SIF.</li>
      <li><b>Cualquier otro PDF</b> (resumen de SIF, matriz causa-efecto, P&ID…): queda como <b>documento de consulta</b>, sin extraer datos.</li>
      <li>Si carga un documento con el mismo número, reemplaza al anterior.</li></ul>
    <div id="sifDocs"><div class="meta">Cargando…</div></div>
    <div class="drop" id="drop" style="margin-top:12px"><b>Arrastre aquí uno o varios PDF</b><br>o haga clic para seleccionarlos</div>
    <input type="file" id="file" accept="application/pdf,.pdf" multiple class="hidden">
    <div class="field" style="margin-top:10px"><label>Título para documentos de consulta (opcional)</label><input id="sifTitle" maxlength="200" placeholder="ej. Resumen de SIF FCC (si se deja vacío se usa el nombre del archivo)"></div>
    <div class="progress hidden" id="prog"><div></div></div><div class="msg" id="upMsg"></div>
    <div class="toolbar" style="justify-content:flex-end;margin:10px 0 0"><button class="btn" data-x>Cerrar</button></div>`);
  const msg = m.querySelector('#upMsg'), prog = m.querySelector('#prog'), bar = prog.firstElementChild;
  const draw = async () => {
    const j = await api(`/api/admin/units/${u.id}/sif`);
    m.querySelector('#sifDocs').innerHTML = j.docs.length ? `<p class="meta"><b>${j.withSil}</b> SIF con SIL requerido · ${j.total - j.withSil} enclavamientos sin SIL.</p>
      <table class="units"><thead><tr><th>Documento</th><th>Tipo</th><th>SIF</th><th>Cargado</th><th></th></tr></thead><tbody>${j.docs.map(d => `<tr>
        <td><b>${esc(d.kind === 'reference' ? d.title : (d.number || d.original))}</b> ${esc(d.kind === 'reference' ? '' : d.revision || '')}<div class="meta">${esc(d.kind === 'reference' ? d.original : d.title)} · ${d.pages} págs.</div>${d.warnings.length ? `<div class="meta" style="color:var(--warn)">${d.warnings.map(esc).join('<br>')}</div>` : ''}</td>
        <td>${d.kind === 'srs' ? 'SRS' : d.kind === 'verification' ? 'Verificación SIL' : 'Consulta'}</td><td>${d.kind === 'reference' ? '—' : d.count}</td><td>${fmtDate(d.at)}<div class="meta">${esc(d.by)}</div></td>
        <td><div class="actions"><a class="btn" href="/api/units/${esc(u.id)}/sif/docs/${esc(d.id)}" target="_blank" rel="noopener">Ver</a><button class="btn danger" data-del="${esc(d.id)}" title="Quitar documento">🗑</button></div></td></tr>`).join('')}</tbody></table>
      ${u.published ? '' : '<div class="warnbox">La unidad aún no tiene HAZOP publicado: la pestaña SIF se verá cuando se publique.</div>'}`
      : '<div class="infobox">Aún no hay documentos SIF para esta unidad.</div>';
    m.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const d = j.docs.find(x => x.id === b.dataset.del);
      if (!window.confirm(`¿Quitar ${d.number || d.original} de la unidad ${u.code}? Sus SIF dejarán de mostrarse.`)) return;
      try { await api(`/api/admin/units/${u.id}/sif/docs/${encodeURIComponent(d.id)}`, { method: 'DELETE' }); await draw(); } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
    });
  };
  const send = f => new Promise(res => {
    const fd = new FormData(); fd.append('title', m.querySelector('#sifTitle').value); fd.append('pdf', f);
    const xhr = new XMLHttpRequest();
    xhr.upload.onprogress = e => { bar.style.width = (e.loaded / e.total * 100).toFixed(0) + '%'; if (e.loaded === e.total) msg.textContent = `Procesando ${f.name} (puede tardar unos segundos por cada 100 páginas)…`; };
    xhr.onload = () => { let j = {}; try { j = JSON.parse(xhr.responseText || '{}'); } catch {} res(xhr.status === 200 ? { ok: true, j } : { ok: false, err: j.error || 'Error al procesar' }); };
    xhr.onerror = () => res({ ok: false, err: 'Error de red' });
    xhr.open('POST', `/api/admin/units/${u.id}/sif`); xhr.setRequestHeader('X-Requested-With', 'hazop-admin'); xhr.send(fd);
  });
  const upload = async files => {
    files = [...files].filter(f => /\.pdf$/i.test(f.name)); if (!files.length) return;
    prog.classList.remove('hidden'); const out = [];
    for (const f of files) {
      msg.className = 'msg'; msg.textContent = `Subiendo ${f.name}…`; bar.style.width = '0';
      const r = await send(f);
      const k = r.ok && r.j.doc.kind;
      out.push(!r.ok ? `✘ ${f.name}: ${r.err}` : k === 'reference' ? `✔ ${f.name}: documento de consulta “${r.j.doc.title}”${r.j.replaced.length ? ' (reemplaza la versión anterior)' : ''}`
        : `✔ ${f.name}: ${k === 'srs' ? 'SRS' : 'Verificación SIL'} ${r.j.doc.number} · ${r.j.doc.count} SIF${r.j.replaced.length ? ' (reemplaza la versión anterior)' : ''}`);
    }
    prog.classList.add('hidden'); msg.className = out.some(x => x.startsWith('✘')) ? 'msg err' : 'msg ok'; msg.innerHTML = out.map(esc).join('<br>');
    await draw();
  };
  const drop = m.querySelector('#drop'), input = m.querySelector('#file');
  drop.onclick = () => input.click(); input.onchange = () => upload(input.files);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); upload(e.dataTransfer.files); };
  m.querySelector('[data-x]').onclick = closeModal;
  try { await draw(); } catch (err) { m.querySelector('#sifDocs').innerHTML = `<div class="msg err">${esc(err.message)}</div>`; }
}

// ---------- HAZOP de paquetes ----------
// Uno o varios PDF. Cada uno queda como borrador de su paquete, debajo de la unidad; el HAZOP principal no cambia.
function packagesModal(u) {
  const m = openModal(`<h3>HAZOP de paquetes · ${esc(u.code)}</h3>
    <p class="meta">Se muestran dentro de ${esc(u.code)}, separados del HAZOP principal, que <b>no se reemplaza</b>. El código y el nombre se toman del PDF. Si el paquete ya existe, queda como nueva revisión.</p>
    <div class="drop" id="drop"><b>Arrastre aquí uno o varios PDF</b><br>o haga clic para seleccionarlos</div>
    <input type="file" id="file" accept="application/pdf,.pdf" multiple class="hidden">
    <details><summary class="meta">Indicar código y nombre (solo al cargar un archivo)</summary>
      <div class="field" style="margin-top:8px"><label>Código del paquete</label><input id="pcode" maxlength="60" placeholder="ej. FCC-H-002"></div>
      <div class="field"><label>Nombre</label><input id="pname" maxlength="120" placeholder="ej. Generador de vapor de gases de combustión"></div></details>
    <div class="progress hidden" id="prog"><div></div></div><div class="msg" id="upMsg"></div><div id="out"></div>
    <div class="toolbar" style="justify-content:flex-end;margin:10px 0 0"><button class="btn" data-x>Cerrar</button></div>`);
  const msg = m.querySelector('#upMsg'), prog = m.querySelector('#prog'), bar = prog.firstElementChild, out = m.querySelector('#out');
  let busy = false;
  const upload = async files => {
    files = [...files].filter(f => /\.pdf$/i.test(f.name)); if (!files.length || busy) return;
    busy = true; prog.classList.remove('hidden'); out.innerHTML = ''; let ok = 0;
    for (const [i, f] of files.entries()) {
      msg.className = 'msg'; msg.textContent = `Procesando ${i + 1} de ${files.length}: ${f.name}…`; bar.style.width = (i / files.length * 100) + '%';
      const fd = new FormData();
      if (files.length === 1) { fd.append('code', m.querySelector('#pcode').value); fd.append('name', m.querySelector('#pname').value); }
      fd.append('pdf', f);
      try {
        const j = await api(`/api/admin/units/${u.id}/packages`, { method: 'POST', body: fd }), s = j.draft.stats; ok++;
        out.insertAdjacentHTML('beforeend', `<div class="infobox" style="margin-top:8px"><b>${esc(j.package.code)}</b> · ${esc(j.package.name)}<br>${s.nodes} nodos · ${s.causes} causas · ${s.safeguards} salvaguardas${j.package.created ? '' : ' · nueva revisión'}${j.draft.warnings.length ? `<div style="color:var(--warn)">${j.draft.warnings.map(esc).join('<br>')}</div>` : ''}</div>`);
      } catch (err) { out.insertAdjacentHTML('beforeend', `<div class="warnbox" style="margin-top:8px">${esc(f.name)}: ${esc(err.message)}</div>`); }
    }
    busy = false; prog.classList.add('hidden'); msg.className = ok === files.length ? 'msg ok' : 'msg err';
    msg.textContent = `${ok} de ${files.length} cargado(s) como borrador. Revíselos y publíquelos en la lista de unidades.`;
    loadUnits();
  };
  const drop = m.querySelector('#drop'), input = m.querySelector('#file');
  drop.onclick = () => input.click(); input.onchange = () => { upload(input.files); };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); upload(e.dataTransfer.files); };
  m.querySelector('[data-x]').onclick = closeModal;
}

function uploadModal(u) {
  const m = openModal(`<h3>Cargar HAZOP · ${esc(u.code)}</h3><p class="meta">${esc(u.name)} — PDF exportado desde PHAWorks (hojas de trabajo HAZOP/SIL con texto, no escaneado).${u.parent ? '' : ' Este es el <b>HAZOP principal</b>; para los paquetes de la unidad use “+ Paquetes”.'}</p>
    <div class="drop" id="drop"><b>Arrastre aquí el PDF</b><br>o haga clic para seleccionarlo<br><span id="fname" class="meta"></span></div>
    <input type="file" id="file" accept="application/pdf,.pdf" class="hidden">
    <div class="field"><label>Revisión del estudio</label><input id="rev" maxlength="60" placeholder="ej. Rev. 01 — Actualización 2026 (si se deja vacío se toma del PDF)"></div>
    <div class="field"><label>Título del documento (opcional)</label><input id="dtitle" maxlength="200" placeholder="ej. Actualización estudio HAZOP-SIL FCC/RG1"></div>
    <div class="progress hidden" id="prog"><div></div></div><div class="msg" id="upMsg"></div>
    <div id="result"></div>
    <div class="toolbar" style="justify-content:flex-end;margin:10px 0 0" id="upBtns"><button class="btn" data-x>Cancelar</button><button class="btn primary" id="go" disabled>Cargar y procesar</button></div>`);
  let file = null;
  const drop = m.querySelector('#drop'), input = m.querySelector('#file');
  const pick = f => { if (!f) return; if (!/\.pdf$/i.test(f.name)) { m.querySelector('#upMsg').className = 'msg err'; m.querySelector('#upMsg').textContent = 'Seleccione un archivo PDF.'; return; } file = f; m.querySelector('#fname').textContent = `${f.name} · ${(f.size / 1048576).toFixed(1)} MB`; m.querySelector('#go').disabled = false; };
  drop.onclick = () => input.click(); input.onchange = () => pick(input.files[0]);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); };
  m.querySelector('[data-x]').onclick = closeModal;
  m.querySelector('#go').onclick = () => {
    const fd = new FormData(); fd.append('revision', m.querySelector('#rev').value); fd.append('docTitle', m.querySelector('#dtitle').value); fd.append('pdf', file);
    const xhr = new XMLHttpRequest(); const prog = m.querySelector('#prog'), bar = prog.firstElementChild, msg = m.querySelector('#upMsg');
    prog.classList.remove('hidden'); m.querySelector('#go').disabled = true; msg.className = 'msg'; msg.textContent = 'Subiendo…';
    xhr.upload.onprogress = e => { bar.style.width = (e.loaded / e.total * 100).toFixed(0) + '%'; if (e.loaded === e.total) msg.textContent = 'Procesando el PDF (puede tardar unos segundos por cada 100 páginas)…'; };
    xhr.onload = () => {
      const j = JSON.parse(xhr.responseText || '{}');
      if (xhr.status !== 200) { msg.className = 'msg err'; msg.textContent = j.error || 'Error al procesar'; m.querySelector('#go').disabled = false; return; }
      msg.className = 'msg ok'; msg.textContent = '✔ PDF procesado. Revise el borrador antes de publicarlo.';
      const s = j.draft.stats;
      m.querySelector('#result').innerHTML = `<div class="stats"><div class="stat"><b>${s.nodes}</b><span>nodos</span></div><div class="stat"><b>${s.causes}</b><span>causas</span></div><div class="stat"><b>${s.consequences}</b><span>consecuencias</span></div><div class="stat"><b>${s.safeguards}</b><span>salvaguardas</span></div><div class="stat"><b>${s.high}</b><span>riesgo 1–2</span></div></div>
        <p class="meta">Documento: ${esc(j.meta.title)} · ${esc(j.meta.company)} · ${j.meta.pages} páginas (${s.worksheetPages} hojas de trabajo)</p>
        ${j.draft.warnings.length ? `<div class="warnbox">${j.draft.warnings.map(esc).join('<br>')}</div>` : '<div class="infobox">Sin advertencias de formato. Aun así, verifique al menos un nodo contra el PDF original.</div>'}`;
      m.querySelector('#upBtns').innerHTML = `<button class="btn" data-x>Cerrar</button><button class="btn primary" data-prev>Revisar borrador</button>`;
      m.querySelector('[data-x]').onclick = () => { closeModal(); loadUnits(); };
      m.querySelector('[data-prev]').onclick = async () => { closeModal(); await loadUnits(); openPreview(units.find(x => x.id === u.id)); };
    };
    xhr.onerror = () => { msg.className = 'msg err'; msg.textContent = 'Error de red'; m.querySelector('#go').disabled = false; };
    xhr.open('POST', `/api/admin/units/${u.id}/upload`); xhr.setRequestHeader('X-Requested-With', 'hazop-admin'); xhr.send(fd);
  };
}

// ---------- vista previa del borrador (mismo visor que verán los operadores) ----------
async function openPreview(u) {
  const d = await api(`/api/admin/units/${u.id}/draft`);
  previewUnit = u;
  $('panel').classList.add('hidden'); $('adminTabs').classList.add('hidden'); $('previewWrap').classList.remove('hidden');
  $('previewTitle').textContent = `VISTA PREVIA — ${u.code} · ${d.unit.docTitle || ''} · ${fmtRev(d.unit.revision)} (borrador no publicado)`;
  createViewer($('previewRoot'), { nodes: d.nodes, scenarios: d.scenarios, equipment: d.equipment });
  scrollTo(0, 0);
}
$('previewClose').onclick = () => { $('previewWrap').classList.add('hidden'); $('panel').classList.remove('hidden'); $('adminTabs').classList.remove('hidden'); $('previewRoot').innerHTML = ''; };
$('previewPublish').onclick = async () => {
  if (!previewUnit) return;
  if (!(await confirmBox(`¿Publicar el HAZOP de ${previewUnit.code}?`, 'Quedará visible para todo el personal en la consulta operativa.', 'Publicar'))) return;
  try { await api(`/api/admin/units/${previewUnit.id}/publish`, { method: 'POST' }); $('previewClose').click(); loadUnits(); }
  catch (err) { alertBox('No se pudo publicar', err.message); }
};

// ---------- registro ----------
const ACT = { LOGIN: 'Inicio de sesión', LOGOUT: 'Cierre de sesión', LOGIN_FALLIDO: 'Intento fallido', CREAR_UNIDAD: 'Unidad creada', EDITAR_UNIDAD: 'Unidad editada', ELIMINAR_UNIDAD: 'Unidad eliminada', CARGA_PDF: 'PDF cargado', PUBLICAR: 'Publicado', DESCARTAR_BORRADOR: 'Borrador descartado', DESPUBLICAR: 'Retirado de la consulta' };
async function loadAudit() {
  const rows = await api('/api/admin/audit');
  $('auditRows').innerHTML = rows.map(r => `<tr><td>${fmtDate(r.at)}</td><td>${esc(r.user)}</td><td>${esc(ACT[r.action] || r.action)}</td><td>${esc(r.detail)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Sin eventos</td></tr>';
}

// ---------- inicio ----------
const me = await api('/api/me').catch(() => null);
me ? showPanel(me) : showLogin();
