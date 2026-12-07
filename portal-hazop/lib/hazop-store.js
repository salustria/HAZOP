// Unidades y revisiones HAZOP en PostgreSQL.
// La salida del parser (nodos, causas con su desviación, consecuencias con su riesgo, salvaguardas y
// recomendaciones) se guarda en tablas y se reconstruye con exactamente la misma forma JSON que
// produce parser/phaworks.js, así el frontend no cambia.
import { query, tx } from './db.js';

const iso = v => (v instanceof Date ? v.toISOString() : v ?? null);

// Fila de hazop_revisions → objeto "revisión" con la forma que usaba catalog.json
function revInfo(r) {
  if (!r) return null;
  const o = {
    id: Number(r.id), file: r.pdf_path, original: r.original_name, revision: r.revision, docTitle: r.doc_title,
    at: iso(r.status === 'draft' ? r.uploaded_at : r.published_at ?? r.uploaded_at),
    uploadedAt: iso(r.uploaded_at), by: r.uploaded_by, stats: r.stats, warnings: r.warnings,
  };
  if (r.published_by) o.publishedBy = r.published_by;
  if (r.replaced_at) o.replacedAt = iso(r.replaced_at);
  if (r.unpublished) o.unpublished = true;
  return o;
}
const REV_COLS = 'id, unit_id, status, pdf_path, original_name, revision, doc_title, uploaded_at, uploaded_by, published_at, published_by, replaced_at, unpublished, stats, warnings';

// ---------- unidades ----------
// Lista plana: unidades de proceso y sus paquetes (parent = id de la unidad a la que pertenecen)
export async function listUnits() {
  const [{ rows: units }, { rows: revs }] = await Promise.all([
    query('select id, code, name, area, parent_id as parent from units order by code'),
    query(`select ${REV_COLS} from hazop_revisions order by coalesce(replaced_at, published_at, uploaded_at) desc`),
  ]);
  return units.map(u => {
    const mine = revs.filter(r => r.unit_id === u.id);
    return { ...u,
      published: revInfo(mine.find(r => r.status === 'published')),
      draft: revInfo(mine.find(r => r.status === 'draft')),
      history: mine.filter(r => r.status === 'archived').map(revInfo) };
  });
}
export async function getUnit(id) {
  const { rows: [u] } = await query('select id, code, name, area, parent_id as parent from units where id = $1', [id]);
  if (!u) return null;
  const { rows } = await query(`select ${REV_COLS} from hazop_revisions where unit_id = $1 and status in ('draft', 'published')`, [id]);
  return { ...u, published: revInfo(rows.find(r => r.status === 'published')), draft: revInfo(rows.find(r => r.status === 'draft')) };
}
export async function createUnit({ id, code, name, area }) {
  const { rowCount } = await query('insert into units (id, code, name, area) values ($1, $2, $3, $4) on conflict (id) do nothing', [id, code, name, area]);
  return rowCount === 1;
}
// Paquete de una unidad: lo crea si no existe (mismo código = mismo paquete). Devuelve { id, created }.
export async function ensurePackage(parent, { id, code, name, area }) {
  const { rowCount } = await query('insert into units (id, code, name, area, parent_id) values ($1, $2, $3, $4, $5) on conflict (id) do nothing', [id, code, name, area, parent]);
  return { id, created: rowCount === 1 };
}
// Quita un paquete recién creado que se quedó sin ningún HAZOP (carga fallida)
export const dropEmptyPackage = id => query('delete from units u where id = $1 and parent_id is not null and not exists (select 1 from hazop_revisions r where r.unit_id = u.id)', [id]);
export async function updateUnit(id, fields) {
  const { rowCount } = await query('update units set name = coalesce($2, name), area = coalesce($3, area) where id = $1', [id, fields.name ?? null, fields.area ?? null]);
  return rowCount === 1;
}
// Borra la unidad con todo lo suyo (incluidos sus paquetes). Devuelve las rutas de PDF a eliminar del Storage, o null si no existía.
export async function deleteUnit(id) {
  return tx(async c => {
    const { rows: pdfs } = await c.query(`with u as (select id from units where id = $1 or parent_id = $1)
      select pdf_path from hazop_revisions where unit_id in (select id from u) union all select pdf_path from sif_documents where unit_id in (select id from u)`, [id]);
    const { rowCount } = await c.query('delete from units where id = $1', [id]);
    return rowCount ? pdfs.map(r => r.pdf_path).filter(Boolean) : null;
  });
}

// ---------- datos del parser ↔ tablas ----------
const s = v => (v == null ? '' : String(v));
const arr = v => (Array.isArray(v) ? v : []);

// Inserta una revisión con todos sus datos. `c` es un cliente dentro de una transacción.
export async function insertRevision(c, unitId, status, info, d) {
  const { rows: [{ id }] } = await c.query(
    `insert into hazop_revisions (unit_id, status, pdf_path, original_name, revision, doc_title, uploaded_at, uploaded_by,
       published_at, published_by, replaced_at, unpublished, meta, stats, warnings, equipment)
     values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()), $8, $9, $10, $11, $12, $13, $14, $15, $16) returning id`,
    [unitId, status, info.pdfPath ?? null, s(info.original), s(info.revision), s(info.docTitle), info.uploadedAt ?? null, s(info.by),
      info.publishedAt ?? null, info.publishedBy ?? null, info.replacedAt ?? null, !!info.unpublished,
      JSON.stringify(d?.meta ?? {}), JSON.stringify(d?.stats ?? info.stats ?? {}), JSON.stringify(d?.warnings ?? info.warnings ?? []), JSON.stringify(d?.equipment ?? {})]);
  if (!d) return Number(id); // entrada de historial sin datos (solo metadatos)

  const nodes = arr(d.nodes).map(n => ({ node_id: n.id, name: s(n.name), drawings: arr(n.drawings), pages: arr(n.pages), equipment: arr(n.eq) }));
  const causes = [], cons = [], sgs = [];
  arr(d.scenarios).forEach((x, i) => {
    const cid = Number.isInteger(x.id) ? x.id : i;
    causes.push({ cause_id: cid, node_id: x.node, parameter: s(x.param), guide_word: s(x.gw), deviation: s(x.dev), cause: s(x.cause), a1: x.a1 ?? null,
      notes: s(x.notes), recommendations: s(x.recs), page: x.page ?? null, equipment: arr(x.eq), instruments: arr(x.ins), sifs: arr(x.sif) });
    arr(x.cons).forEach((k, ci) => {
      cons.push({ cause_id: cid, position: ci, text: s(k.text), category: k.cat ?? null, severity: k.sev ?? null, likelihood: k.lik ?? null, risk: k.risk ?? null });
      arr(k.sg).forEach((g, gi) => sgs.push({ cause_id: cid, consequence_position: ci, position: gi, text: s(g.text), a2: g.a2 ?? null }));
    });
  });
  // Una sola consulta por tabla (jsonb_to_recordset), sin importar el tamaño del estudio
  await c.query(`insert into hazop_nodes (revision_id, node_id, name, drawings, pages, equipment)
    select $1::bigint, x.* from jsonb_to_recordset($2::jsonb) as x(node_id int, name text, drawings text[], pages int[], equipment text[])`, [id, JSON.stringify(nodes)]);
  await c.query(`insert into hazop_causes (revision_id, cause_id, node_id, parameter, guide_word, deviation, cause, a1, notes, recommendations, page, equipment, instruments, sifs)
    select $1::bigint, x.* from jsonb_to_recordset($2::jsonb) as x(cause_id int, node_id int, parameter text, guide_word text, deviation text, cause text, a1 text,
      notes text, recommendations text, page int, equipment text[], instruments text[], sifs text[])`, [id, JSON.stringify(causes)]);
  await c.query(`insert into hazop_consequences (revision_id, cause_id, position, text, category, severity, likelihood, risk)
    select $1::bigint, x.* from jsonb_to_recordset($2::jsonb) as x(cause_id int, position int, text text, category text, severity text, likelihood text, risk text)`, [id, JSON.stringify(cons)]);
  await c.query(`insert into hazop_safeguards (revision_id, cause_id, consequence_position, position, text, a2)
    select $1::bigint, x.* from jsonb_to_recordset($2::jsonb) as x(cause_id int, consequence_position int, position int, text text, a2 text)`, [id, JSON.stringify(sgs)]);
  return Number(id);
}

// Reconstruye { meta, nodes, scenarios, warnings, equipment, stats } de una revisión
export async function loadRevisionData(revId) {
  const [{ rows: [r] }, { rows: nodes }, { rows: causes }, { rows: cons }, { rows: sgs }] = await Promise.all([
    query('select meta, stats, warnings, equipment from hazop_revisions where id = $1', [revId]),
    query('select node_id, name, drawings, pages, equipment from hazop_nodes where revision_id = $1 order by node_id', [revId]),
    query('select * from hazop_causes where revision_id = $1 order by cause_id', [revId]),
    query('select cause_id, position, text, category, severity, likelihood, risk from hazop_consequences where revision_id = $1 order by cause_id, position', [revId]),
    query('select cause_id, consequence_position, text, a2 from hazop_safeguards where revision_id = $1 order by cause_id, consequence_position, position', [revId]),
  ]);
  if (!r) return null;
  const consBy = new Map();
  for (const k of cons) {
    const o = { text: k.text, cat: k.category, sev: k.severity, lik: k.likelihood, risk: k.risk, sg: [] };
    if (!consBy.has(k.cause_id)) consBy.set(k.cause_id, []);
    consBy.get(k.cause_id)[k.position] = o;
  }
  for (const g of sgs) consBy.get(g.cause_id)[g.consequence_position].sg.push({ text: g.text, a2: g.a2 });
  return {
    meta: r.meta,
    nodes: nodes.map(n => ({ id: n.node_id, name: n.name, drawings: n.drawings, pages: n.pages, eq: n.equipment })),
    scenarios: causes.map(x => ({ node: x.node_id, param: x.parameter, gw: x.guide_word, dev: x.deviation, cause: x.cause, a1: x.a1,
      cons: consBy.get(x.cause_id) || [], notes: x.notes, recs: x.recommendations, page: x.page, eq: x.equipment, ins: x.instruments, sif: x.sifs, id: x.cause_id })),
    warnings: r.warnings, equipment: r.equipment, stats: r.stats,
  };
}

// ---------- flujo borrador → publicado ----------
// Guarda un borrador nuevo (reemplaza el anterior). Devuelve { draft, oldPdf }.
export async function saveDraft(unitId, data, info) {
  return tx(async c => {
    const { rows: [old] } = await c.query(`delete from hazop_revisions where unit_id = $1 and status = 'draft' returning pdf_path`, [unitId]);
    const id = await insertRevision(c, unitId, 'draft', info, data);
    const { rows: [r] } = await c.query(`select ${REV_COLS} from hazop_revisions where id = $1`, [id]);
    return { draft: revInfo(r), oldPdf: old?.pdf_path || null };
  });
}
export async function publishDraft(unitId, by) {
  return tx(async c => {
    const { rows: [d] } = await c.query(`select id, revision from hazop_revisions where unit_id = $1 and status = 'draft' for update`, [unitId]);
    if (!d) return null;
    await c.query(`update hazop_revisions set status = 'archived', replaced_at = now() where unit_id = $1 and status = 'published'`, [unitId]);
    await c.query(`update hazop_revisions set status = 'published', published_at = now(), published_by = $2 where id = $1`, [d.id, by]);
    return d;
  });
}
// Descarta el borrador. Devuelve la ruta de su PDF ('' si no tenía), o null si no había borrador.
export async function discardDraft(unitId) {
  const { rows: [d] } = await query(`delete from hazop_revisions where unit_id = $1 and status = 'draft' returning pdf_path`, [unitId]);
  return d ? d.pdf_path || '' : null;
}
export async function unpublish(unitId) {
  const { rowCount } = await query(`update hazop_revisions set status = 'archived', replaced_at = now(), unpublished = true where unit_id = $1 and status = 'published'`, [unitId]);
  return rowCount === 1;
}
