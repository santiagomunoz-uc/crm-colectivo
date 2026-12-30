-- Migraciones 0003, 0004 y 0005 juntas, para pegar una sola vez en el SQL Editor de Supabase.
-- Se pueden correr más de una vez sin dañar nada.

-- ===== 0003_prospeccion.sql =====
-- 0003 · Fase de obtención de leads fríos (módulo Prospección)
-- Idempotente: se puede correr dos veces sin romper nada.

create table if not exists import_batches (
  id          uuid primary key default gen_random_uuid(),
  source      text not null,                 -- SECOP II, TED, USAspending, Contracts Finder, Workana, Freelancer.com, Directorio, Red directa, Otro
  file_name   text,
  created_by  uuid references members(id) on delete set null,
  row_count   integer not null default 0,
  created_at  timestamptz not null default now()
);
alter table import_batches enable row level security;

alter table accounts
  add column if not exists added_by        uuid references members(id) on delete set null,   -- quién lo consiguió
  add column if not exists import_batch_id uuid references import_batches(id) on delete set null,
  add column if not exists source_url      text,          -- enlace al registro de origen (contrato SECOP/TED, directorio…)
  add column if not exists conflict        boolean not null default false, -- cliente del empleador / competidor: no se contacta
  add column if not exists conflict_note   text,
  add column if not exists verified_at     timestamptz;   -- proyectos abiertos: última vez que se confirmó que sigue abierto

create index if not exists accounts_import_batch_idx on accounts(import_batch_id);
create index if not exists accounts_created_at_idx   on accounts(created_at);
create index if not exists activities_to_status_idx  on activities(to_status, occurred_at);

grant all on table import_batches to service_role;

-- ===== 0004_ai_usage.sql =====
-- 0004 · Uso de IA por integrante (límite diario de búsquedas en internet). Idempotente.

create table if not exists ai_usage (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references members(id) on delete cascade,
  kind        text not null check (kind in ('busqueda', 'mensaje')),
  query       text,                          -- lo que se pidió buscar (solo kind = 'busqueda')
  results     integer,                       -- candidatos devueltos
  created_at  timestamptz not null default now()
);
create index if not exists ai_usage_member_kind_idx on ai_usage(member_id, kind, created_at desc);
alter table ai_usage enable row level security;
grant all on table ai_usage to service_role;

-- ===== 0005_ai_jobs.sql =====
-- 0005 · Motor de IA por CLI (Claude Code, opencode…) que corre en el PC de un integrante.
-- La API encola trabajos; el worker local los toma, ejecuta el CLI y guarda el resultado. Idempotente.

create table if not exists ai_jobs (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('mensaje', 'busqueda')),
  status       text not null default 'pendiente' check (status in ('pendiente', 'en_proceso', 'listo', 'error', 'vencido')),
  member_id    uuid references members(id) on delete set null,
  input        jsonb not null,               -- { system, user, meta } armado por la API
  result       jsonb,                        -- JSON crudo que devolvió el CLI
  error        text,
  worker_id    text,
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create index if not exists ai_jobs_status_created_idx on ai_jobs(status, created_at);
alter table ai_jobs enable row level security;

create table if not exists ai_workers (
  id            text primary key,            -- p. ej. 'pc-santiago'
  engine        text not null,               -- 'claude' | 'opencode' | 'custom'
  host          text,
  version       text,
  last_seen_at  timestamptz not null default now()
);
alter table ai_workers enable row level security;

-- Toma el trabajo pendiente más antiguo sin que dos workers tomen el mismo.
create or replace function claim_ai_job(p_worker text)
returns setof ai_jobs
language sql
as $$
  update ai_jobs j
     set status = 'en_proceso', worker_id = p_worker, started_at = now()
   where j.id = (
     select id from ai_jobs
      where status = 'pendiente'
      order by created_at
      for update skip locked
      limit 1)
  returning j.*;
$$;

grant all on table ai_jobs, ai_workers to service_role;
grant execute on function claim_ai_job(text) to service_role;
