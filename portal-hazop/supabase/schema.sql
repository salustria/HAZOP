-- Portal HAZOP-SIL · esquema de base de datos (Supabase / PostgreSQL)
--
-- El servidor ejecuta este archivo automáticamente al arrancar. Es idempotente: se puede
-- correr varias veces sin perder datos. También puede pegarse en el SQL Editor de Supabase.
--
-- Seguridad: todas las tablas tienen RLS activado y NINGUNA política. Así, la API pública de
-- Supabase (clave anon / PostgREST) no puede leer ni escribir nada. El servidor del portal se
-- conecta con DATABASE_URL como rol "postgres", que no está sujeto a RLS.

-- ---------- administradores ----------
create table if not exists admin_users (
  username      text primary key,
  name          text not null default '',
  password_hash text not null,                 -- bcrypt
  created_at    timestamptz not null default now()
);

-- ---------- unidades de proceso ----------
create table if not exists units (
  id         text primary key,                 -- slug del código, p. ej. "fcc-rg1"
  code       text not null,
  name       text not null,
  area       text not null default '',
  created_at timestamptz not null default now()
);

-- Paquetes: el HAZOP de un paquete (p. ej. FCC-H-002) es una fila "hija" de su unidad. Así tiene su propio
-- borrador, publicación e historial, y en la consulta se muestra dentro de la unidad. null = unidad de proceso.
alter table units add column if not exists parent_id text references units(id) on delete cascade;
create index if not exists units_parent on units (parent_id);

-- ---------- revisiones HAZOP (un PDF PHAWorks cargado = una revisión) ----------
-- status: draft (borrador por revisar) · published (visible en la consulta) · archived (historial)
create table if not exists hazop_revisions (
  id            bigserial primary key,
  unit_id       text not null references units(id) on delete cascade,
  status        text not null check (status in ('draft', 'published', 'archived')),
  pdf_path      text,                          -- ruta en el bucket hazop-pdfs
  original_name text not null default '',
  revision      text not null default '',
  doc_title     text not null default '',
  uploaded_at   timestamptz not null default now(),
  uploaded_by   text not null default '',
  published_at  timestamptz,
  published_by  text,
  replaced_at   timestamptz,
  unpublished   boolean not null default false,
  meta          jsonb not null default '{}'::jsonb,   -- título, empresa, instalación, revisión, páginas
  stats         jsonb not null default '{}'::jsonb,
  warnings      jsonb not null default '[]'::jsonb,
  equipment     jsonb not null default '{}'::jsonb    -- índice de equipos → nodos
);
create unique index if not exists hazop_revisions_one_draft     on hazop_revisions (unit_id) where status = 'draft';
create unique index if not exists hazop_revisions_one_published on hazop_revisions (unit_id) where status = 'published';
create index        if not exists hazop_revisions_unit          on hazop_revisions (unit_id, status);

-- ---------- nodos ----------
create table if not exists hazop_nodes (
  revision_id bigint  not null references hazop_revisions(id) on delete cascade,
  node_id     integer not null,
  name        text    not null default '',
  drawings    text[]  not null default '{}',     -- P&ID
  pages       integer[] not null default '{}',
  equipment   text[]  not null default '{}',
  primary key (revision_id, node_id)
);

-- ---------- causas (cada una con su desviación, notas y recomendaciones) ----------
create table if not exists hazop_causes (
  revision_id     bigint  not null references hazop_revisions(id) on delete cascade,
  cause_id        integer not null,              -- orden dentro de la revisión
  node_id         integer not null,
  parameter       text not null default '',      -- desviación: parámetro
  guide_word      text not null default '',      -- desviación: palabra guía
  deviation       text not null default '',      -- desviación: texto
  cause           text not null default '',
  a1              text,
  notes           text not null default '',
  recommendations text not null default '',
  page            integer,
  equipment       text[] not null default '{}',
  instruments     text[] not null default '{}',
  sifs            text[] not null default '{}',
  primary key (revision_id, cause_id)
);
create index if not exists hazop_causes_node on hazop_causes (revision_id, node_id);

-- ---------- consecuencias y riesgo ----------
create table if not exists hazop_consequences (
  revision_id bigint  not null,
  cause_id    integer not null,
  position    integer not null,
  text        text not null default '',
  category    text,
  severity    text,
  likelihood  text,
  risk        text,                              -- nivel de riesgo de la matriz (1 = mayor)
  primary key (revision_id, cause_id, position),
  foreign key (revision_id, cause_id) references hazop_causes(revision_id, cause_id) on delete cascade
);

-- ---------- salvaguardas ----------
create table if not exists hazop_safeguards (
  revision_id          bigint  not null,
  cause_id             integer not null,
  consequence_position integer not null,
  position             integer not null,
  text                 text not null default '',
  a2                   text,
  primary key (revision_id, cause_id, consequence_position, position),
  foreign key (revision_id, cause_id, consequence_position)
    references hazop_consequences(revision_id, cause_id, position) on delete cascade
);

-- ---------- documentos SIF (SRS, verificaciones SIL y documentos de consulta) ----------
create table if not exists sif_documents (
  unit_id       text not null references units(id) on delete cascade,
  id            text not null,
  kind          text not null,                   -- srs | verification | reference
  number        text not null default '',
  revision      text not null default '',
  title         text not null default '',
  pages         integer,
  original_name text not null default '',
  uploaded_at   timestamptz not null default now(),
  uploaded_by   text not null default '',
  pdf_path      text,                            -- ruta en el bucket hazop-pdfs
  warnings      jsonb not null default '[]'::jsonb,
  sifs          jsonb not null default '[]'::jsonb,   -- SIF extraídas por parser/sif.js
  primary key (unit_id, id)
);

-- ---------- bitácora de administración ----------
create table if not exists audit_log (
  id       bigserial primary key,
  at       timestamptz not null default now(),
  username text not null default '',
  action   text not null,
  detail   text not null default ''
);

-- ---------- sesiones (connect-pg-simple) ----------
create table if not exists session (
  sid    varchar      not null primary key,
  sess   json         not null,
  expire timestamp(6) not null
);
create index if not exists session_expire on session (expire);

-- ---------- RLS: bloquea el acceso por la API pública de Supabase ----------
alter table admin_users        enable row level security;
alter table units              enable row level security;
alter table hazop_revisions    enable row level security;
alter table hazop_nodes        enable row level security;
alter table hazop_causes       enable row level security;
alter table hazop_consequences enable row level security;
alter table hazop_safeguards   enable row level security;
alter table sif_documents      enable row level security;
alter table audit_log          enable row level security;
alter table session            enable row level security;
