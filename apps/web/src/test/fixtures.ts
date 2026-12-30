// Datos de prueba con las formas de CONTRACT.md y los integrantes del seed.
import type { Account, AccountDetail, Dashboard, Member, MessageTemplate, ProjectListItem } from "@/lib/types";

const TS = "2026-12-01T15:00:00Z";

export const MEMBERS: Member[] = [
  { id: "00000000-0000-4000-8000-0000000000a1", code: "JP", full_name: "Juan Pablo Rondón", role: "Proyectos y comercial", color: "#2A7F86", email: null, auth_user_id: null, created_at: TS },
  { id: "00000000-0000-4000-8000-0000000000a2", code: "SM", full_name: "Santiago Muñoz", role: "Automatización y software", color: "#E8793A", email: null, auth_user_id: null, created_at: TS },
  { id: "00000000-0000-4000-8000-0000000000a3", code: "SO", full_name: "Sara Ortegón", role: "Mantenimiento y flotas", color: "#3D5A8A", email: null, auth_user_id: null, created_at: TS },
  { id: "00000000-0000-4000-8000-0000000000a4", code: "MO", full_name: "Michel Osorio", role: "SST y ambiental", color: "#4E8A3A", email: null, auth_user_id: null, created_at: TS },
];
export const [JP, SM, SO, MO] = MEMBERS;

export function account(over: Partial<Account> = {}): Account {
  return {
    id: "acc-1",
    name: "Metalmecánica Andina SAS",
    kind: "empresa",
    status: "contactado",
    priority: 1,
    country: "Colombia",
    city: "Bogotá",
    region: "Colombia",
    sector: "Metalmecánica",
    recent_award: "Planta de Tocancipá",
    award_month: null,
    offer: null,
    website: "andina.test",
    email: "compras@andina.test",
    phone: null,
    channel: "correo",
    language: "es",
    owner_id: SO.id,
    service_line_id: 3,
    platform: null,
    platform_url: null,
    budget_min_usd: null,
    budget_max_usd: null,
    proposals_count: null,
    source: null,
    notes: null,
    last_contact_at: "2026-12-19T15:00:00Z",
    next_followup_at: "2026-12-22T15:00:00Z",
    created_at: TS,
    updated_at: TS,
    owner: SO,
    ...over,
  };
}

/** Cuenta sin responsable, país ni ciudad (proyecto abierto de plataforma). */
export const ORPHAN_ACCOUNT = account({
  id: "acc-2",
  name: "Rediseño de soporte en SolidWorks",
  kind: "proyecto_abierto",
  status: "frio",
  priority: null,
  country: null,
  city: null,
  region: null,
  sector: null,
  owner_id: null,
  owner: null,
  platform: "Workana",
  budget_min_usd: "250",
  budget_max_usd: "500",
  next_followup_at: null,
  last_contact_at: null,
  language: null,
  recent_award: null,
  email: null,
});

export function accountDetail(over: Partial<AccountDetail> = {}): AccountDetail {
  const base = account();
  return {
    ...base,
    owner: SO,
    contacts: [
      { id: "c-1", account_id: base.id, full_name: "Ana Pérez", position: "Compras", email: "ana@andina.test", phone: null, linkedin: null, is_decision_maker: true, created_at: TS },
    ],
    activities: [],
    projects: [],
    ...over,
  };
}

export function project(over: Partial<ProjectListItem> = {}): ProjectListItem {
  return {
    id: "p-1",
    account_id: "acc-1",
    name: "Plan de mantenimiento de flota",
    description: null,
    status: "en_curso",
    package: "flota_al_dia",
    billing: "proyecto_cerrado",
    lead_id: SO.id,
    sold_by_id: JP.id,
    service_line_ids: [3, 4, 2],
    estimated_hours: "40",
    hourly_rate_cop: "42000",
    direct_costs_cop: "0",
    amount_cop: "4500000",
    platform_fee_cop: "0",
    advance_paid: true,
    final_paid: false,
    start_date: "2026-12-01",
    due_date: "2026-12-30",
    delivered_at: null,
    created_at: TS,
    updated_at: TS,
    account: { id: "acc-1", name: "Metalmecánica Andina SAS" },
    lead: SO,
    progress: { done: 2, total: 5, ratio: 0.4 },
    ...over,
  };
}

/** Proyecto sin cuenta, sin monto, sin responsable ni progreso. */
export const BARE_PROJECT = project({
  id: "p-2",
  account_id: null,
  account: null,
  name: "Matriz de riesgos interna",
  status: "propuesta",
  package: "a_medida",
  amount_cop: null,
  estimated_hours: null,
  lead_id: null,
  lead: null,
  sold_by_id: null,
  service_line_ids: [],
  due_date: null,
  progress: null,
});

export const TEMPLATES: MessageTemplate[] = [
  { id: "t-1", name: "Proyecto abierto · español", language: "es", audience: "proyecto_abierto", body: "Hola, [nombre]. Leí que necesitas [resultado]." },
  { id: "t-2", name: "Taller o fabricante · inglés", language: "en", audience: "taller", body: "Hi [name], I saw that [company] was recently awarded [project]." },
  { id: "t-3", name: "Empresa de software · español", language: "es", audience: "software", body: "Hola, [nombre]. Vi que ganaron [proyecto]." },
];

export function dashboard(over: Partial<Dashboard> = {}): Dashboard {
  return {
    pipeline: [
      { status: "frio", count: 60 },
      { status: "contactado", count: 8 },
    ],
    funnel_month: { contacted: 12, diagnostics: 2, quotes: 1, won: 0, goals: { contacted: 50, diagnostics: 10, quotes: 3, won: 1 } },
    followups_due: [account({ next_followup_at: "2026-12-20T15:00:00Z" }), ORPHAN_ACCOUNT],
    top_priority: [account()],
    projects_by_status: [
      { status: "en_curso", count: 2 },
      { status: "propuesta", count: 1 },
    ],
    hours_month_by_member: [
      { member_id: SO.id, code: "SO", full_name: SO.full_name, hours: "12.5" },
      { member_id: SM.id, code: "SM", full_name: SM.full_name, hours: 3 },
    ],
    totals: { accounts: 72, open_projects: 3, revenue_cop: "4500000" },
    ...over,
  };
}
