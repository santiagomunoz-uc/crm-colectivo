-- 0006 · Notificaciones dentro de la app (campana del encabezado). Idempotente.
-- Las crea la API (service role): asignaciones, trabajos de IA terminados y resúmenes diarios de seguimientos y tareas.
-- `dedupe_key` evita repetir la misma notificación (p. ej. 'job:<id>', 'seguimiento:2026-12-23').

create table if not exists notifications (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references members(id) on delete cascade,
  kind        text not null check (kind in ('asignado', 'seguimiento', 'tarea', 'ia_listo', 'ia_error', 'motor_apagado')),
  title       text not null,
  body        text,
  link        text,                          -- ruta interna de la web, p. ej. '/prospectos/<id>'
  account_id  uuid references accounts(id) on delete cascade,
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  dedupe_key  text
);
create unique index if not exists notifications_member_dedupe_uidx
  on notifications(member_id, dedupe_key) where dedupe_key is not null;
create index if not exists notifications_member_read_created_idx
  on notifications(member_id, read_at, created_at desc);
alter table notifications enable row level security;
grant all on table notifications to service_role;
