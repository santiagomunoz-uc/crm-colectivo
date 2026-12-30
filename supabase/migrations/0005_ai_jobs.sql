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
