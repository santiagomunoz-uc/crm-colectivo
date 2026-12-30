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
