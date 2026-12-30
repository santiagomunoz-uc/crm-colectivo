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
