-- CRM Colectivo de Ingeniería Aplicada · esquema base
-- Ejecutar en Supabase (SQL Editor) antes de seed.sql

create extension if not exists "pgcrypto";

-- ───────────── Enums ─────────────
create type account_kind as enum ('empresa', 'proyecto_abierto');

-- Embudo en frío (plan interno diap. 14-15 y clientes diap. 15)
create type lead_status as enum (
  'frio',          -- identificado, sin contacto
  'contactado',    -- primer mensaje enviado
  'seguimiento_1', -- segundo contacto (día 3)
  'seguimiento_2', -- último contacto (día 7)
  'respondio',     -- hubo respuesta / conversación
  'diagnostico',   -- diagnóstico de 30 min agendado o hecho
  'cotizacion',    -- propuesta enviada (48 h)
  'ganado',        -- se convirtió en proyecto
  'perdido',       -- dijo que no / se cerró el proyecto abierto
  'descartado'     -- no aplica / sin respuesta tras seguimiento
);

create type contact_channel as enum ('correo', 'formulario', 'telefono', 'whatsapp', 'linkedin', 'plataforma');

create type activity_type as enum ('mensaje', 'llamada', 'correo', 'reunion', 'nota', 'cambio_estado', 'propuesta');

create type project_status as enum (
  'propuesta',          -- cotización enviada
  'anticipo_pendiente', -- aceptada, falta 50 %
  'en_curso',
  'revision',           -- revisión a mitad de plazo / revisión cruzada
  'entregado',          -- acta de entrega
  'soporte',            -- 15 días de soporte
  'cerrado',
  'cancelado'
);

create type billing_type as enum ('proyecto_cerrado', 'mensualidad', 'bolsa_horas');

create type package_type as enum ('flota_al_dia', 'taller_en_regla', 'llave_en_mano', 'a_medida');

create type task_status as enum ('pendiente', 'en_progreso', 'hecho');

-- ───────────── Catálogos ─────────────
create table members (
  id          uuid primary key default gen_random_uuid(),
  code        text unique not null,          -- JP, SM, SO, MO
  full_name   text not null,
  role        text not null,
  color       text not null,                 -- hex para la UI
  email       text unique,                   -- correo de login en Supabase Auth (solo estos entran a la API)
  auth_user_id uuid unique,                  -- se llena solo en el primer login
  created_at  timestamptz not null default now()
);

create table service_lines (
  id    smallint primary key,                -- 1..5, 6 = línea abierta
  name  text not null,
  color text not null
);

-- ───────────── Cuentas (empresas y proyectos abiertos) ─────────────
create table accounts (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  kind             account_kind not null default 'empresa',
  status           lead_status not null default 'frio',
  priority         smallint,                 -- 1..10 = "empezar por estos diez"; null = sin prioridad
  country          text,
  city             text,
  region           text,                     -- 'Colombia' | 'Latinoamérica' | 'Europa' | 'EE. UU. y Canadá' | 'No visible'
  sector           text,                     -- a qué se dedica
  recent_award     text,                     -- "acaba de ganar" (contrato público)
  award_month      text,                     -- 'sep' | 'oct' | 'nov' | 'dic'
  offer            text,                     -- qué ofrecerle
  website          text,
  email            text,
  phone            text,
  channel          contact_channel,          -- cómo empezar
  language         text default 'es',        -- es | en | de
  owner_id         uuid references members(id) on delete set null,
  service_line_id  smallint references service_lines(id),
  -- solo proyectos abiertos (Workana / Freelancer.com)
  platform         text,
  platform_url     text,
  budget_min_usd   numeric(12,2),
  budget_max_usd   numeric(12,2),
  proposals_count  integer,
  source           text,                     -- SECOP II, TED, USAspending, Contracts Finder, Workana, Freelancer.com, Directorio
  notes            text,
  last_contact_at  timestamptz,
  next_followup_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index accounts_status_idx on accounts(status);
create index accounts_owner_idx on accounts(owner_id);

create table contacts (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references accounts(id) on delete cascade,
  full_name   text not null,
  position    text,
  email       text,
  phone       text,
  linkedin    text,
  is_decision_maker boolean not null default false,
  created_at  timestamptz not null default now()
);

create table activities (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid references accounts(id) on delete cascade,
  project_id  uuid,                          -- FK añadida abajo
  member_id   uuid references members(id) on delete set null,
  type        activity_type not null,
  channel     contact_channel,
  summary     text not null,
  from_status lead_status,
  to_status   lead_status,
  occurred_at timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index activities_account_idx on activities(account_id, occurred_at desc);

-- ───────────── Proyectos ─────────────
create table projects (
  id              uuid primary key default gen_random_uuid(),
  account_id      uuid references accounts(id) on delete set null,
  name            text not null,
  description     text,
  status          project_status not null default 'propuesta',
  package         package_type not null default 'a_medida',
  billing         billing_type not null default 'proyecto_cerrado',
  lead_id         uuid references members(id) on delete set null,   -- responsable
  sold_by_id      uuid references members(id) on delete set null,   -- quien consiguió el cliente (10 % comercial)
  service_line_ids smallint[] not null default '{}',
  estimated_hours numeric(8,2),
  hourly_rate_cop numeric(12,2) not null default 42000,
  direct_costs_cop numeric(14,2) not null default 0,
  amount_cop      numeric(14,2),            -- precio acordado
  platform_fee_cop numeric(14,2) not null default 0,
  advance_paid    boolean not null default false,
  final_paid      boolean not null default false,
  start_date      date,
  due_date        date,
  delivered_at    date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table activities add constraint activities_project_fk
  foreign key (project_id) references projects(id) on delete cascade;

create table project_tasks (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  title       text not null,
  status      task_status not null default 'pendiente',
  assignee_id uuid references members(id) on delete set null,
  due_date    date,
  position    integer not null default 0,
  created_at  timestamptz not null default now()
);

create table time_entries (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  member_id   uuid not null references members(id) on delete cascade,
  hours       numeric(6,2) not null check (hours > 0),
  worked_on   date not null default current_date,
  note        text,
  created_at  timestamptz not null default now()
);

create table message_templates (
  id        uuid primary key default gen_random_uuid(),
  name      text not null,
  language  text not null default 'es',
  audience  text not null,                    -- proyecto_abierto | taller | software | general
  body      text not null
);

-- ───────────── updated_at ─────────────
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger accounts_updated before update on accounts for each row execute function set_updated_at();
create trigger projects_updated before update on projects for each row execute function set_updated_at();

-- ───────────── Seguridad ─────────────
-- El frontend NO lee tablas directamente: todo pasa por la API NestJS con la service_role key.
-- RLS activado sin políticas = nadie con anon key puede leer/escribir.
alter table members enable row level security;
alter table service_lines enable row level security;
alter table accounts enable row level security;
alter table contacts enable row level security;
alter table activities enable row level security;
alter table projects enable row level security;
alter table project_tasks enable row level security;
alter table time_entries enable row level security;
alter table message_templates enable row level security;
