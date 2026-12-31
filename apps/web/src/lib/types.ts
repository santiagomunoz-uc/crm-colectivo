// Tipos que reflejan supabase/migrations/0001_schema.sql y las formas de CONTRACT.md.
// La API responde en snake_case con los mismos nombres de columna.

// ───────────── Enums ─────────────
export const ACCOUNT_KINDS = ["empresa", "proyecto_abierto"] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export const LEAD_STATUSES = [
  "frio",
  "contactado",
  "seguimiento_1",
  "seguimiento_2",
  "respondio",
  "diagnostico",
  "cotizacion",
  "ganado",
  "perdido",
  "descartado",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const CONTACT_CHANNELS = [
  "correo",
  "formulario",
  "telefono",
  "whatsapp",
  "linkedin",
  "plataforma",
] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

export const ACTIVITY_TYPES = [
  "mensaje",
  "llamada",
  "correo",
  "reunion",
  "nota",
  "cambio_estado",
  "propuesta",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const PROJECT_STATUSES = [
  "propuesta",
  "anticipo_pendiente",
  "en_curso",
  "revision",
  "entregado",
  "soporte",
  "cerrado",
  "cancelado",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const BILLING_TYPES = ["proyecto_cerrado", "mensualidad", "bolsa_horas"] as const;
export type BillingType = (typeof BILLING_TYPES)[number];

export const PACKAGE_TYPES = ["flota_al_dia", "taller_en_regla", "llave_en_mano", "a_medida"] as const;
export type PackageType = (typeof PACKAGE_TYPES)[number];

export const TASK_STATUSES = ["pendiente", "en_progreso", "hecho"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

// Postgres `numeric` puede llegar como number o string según el cliente; se normaliza con `num()`.
export type Numeric = number | string;

/** ISO 8601 (timestamptz) */
export type Timestamp = string;
/** YYYY-MM-DD (date) */
export type DateString = string;

// ───────────── Catálogos ─────────────
export interface Member {
  id: string;
  code: string; // JP, SM, SO, MO
  full_name: string;
  role: string;
  color: string;
  email: string | null;
  auth_user_id: string | null;
  created_at: Timestamp;
}

export interface ServiceLine {
  id: number; // 1..6
  name: string;
  color: string;
}

// ───────────── Cuentas ─────────────
export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  status: LeadStatus;
  priority: number | null;
  country: string | null;
  city: string | null;
  region: string | null;
  sector: string | null;
  recent_award: string | null;
  award_month: string | null;
  offer: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  channel: ContactChannel | null;
  language: string | null;
  owner_id: string | null;
  service_line_id: number | null;
  platform: string | null;
  platform_url: string | null;
  budget_min_usd: Numeric | null;
  budget_max_usd: Numeric | null;
  proposals_count: number | null;
  source: string | null;
  notes: string | null;
  last_contact_at: Timestamp | null;
  next_followup_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  owner?: Member | null;
  // Prospección (0003_prospeccion.sql). Opcionales: una API anterior a la migración no los envía.
  /** Integrante que lo consiguió */
  added_by?: string | null;
  import_batch_id?: string | null;
  /** Enlace al registro de origen (contrato SECOP/TED, directorio…) */
  source_url?: string | null;
  /** Cliente del empleador o competidor: no se contacta */
  conflict?: boolean;
  conflict_note?: string | null;
  /** Proyectos abiertos: última vez que se confirmó que sigue abierto */
  verified_at?: Timestamp | null;
  /** Calculada en la API (nunca guardada) */
  qualification?: Qualification;
}

// ───────────── Prospección ─────────────
export const QUALIFICATION_KEYS = ["senal", "linea", "canal", "responsable", "oferta", "decisor"] as const;
export type QualificationKey = (typeof QUALIFICATION_KEYS)[number];

export interface QualificationCheck {
  key: QualificationKey;
  label: string;
  ok: boolean;
}

/** `score` = chequeos cumplidos (0–6); `ready` = canal && responsable && oferta && !conflict */
export interface Qualification {
  score: number;
  ready: boolean;
  checks: QualificationCheck[];
}

export type DuplicateReason = "nombre" | "dominio" | "enlace";

export interface Duplicate {
  id: string;
  name: string;
  status: LeadStatus;
  owner_code: string | null;
  reason: DuplicateReason;
}

export interface DuplicateCheckInput {
  name: string;
  website?: string;
  email?: string;
  platform_url?: string;
}

export type ImportResultKind = "nuevo" | "duplicado" | "invalido";

export interface ImportRowResult {
  index: number;
  result: ImportResultKind;
  errors: string[];
  /** `id` null = repetida dentro del mismo archivo; `index` = fila anterior (base 0) */
  duplicate?: { id: string | null; name: string; reason: DuplicateReason; index?: number };
}

export interface ImportResponse {
  batch_id: string | null;
  created: number;
  skipped: number;
  rows: ImportRowResult[];
}

export interface Batch {
  id: string;
  source: string;
  file_name: string | null;
  row_count: number;
  created_at: Timestamp;
  created_by: { code: string; full_name: string } | null;
  /** Cuentas del lote que aún existen */
  remaining: number;
}

export interface BatchUndoResult {
  deleted: number;
  kept: number;
}

// ───────────── Búsqueda de prospectos en internet con IA (CONTRACT.md) ─────────────
export const SEARCH_REGIONS = ["Colombia", "Latinoamérica", "Europa", "EE. UU. y Canadá"] as const;
export type SearchRegion = (typeof SEARCH_REGIONS)[number];
export type CandidateConfidence = "alta" | "media" | "baja";

/** POST /api/prospecting/search */
export interface ProspectSearchInput {
  query: string; // 10–300
  region?: SearchRegion;
  kind?: AccountKind;
  service_line_id?: number; // 1–6
  max_results?: number; // 5–15 (def. 10)
}

export interface ProspectCandidate {
  index: number;
  name: string;
  kind: AccountKind;
  country: string;
  city: string | null;
  region: string | null;
  sector: string | null;
  website: string | null;
  /** Correo genérico de la empresa (info@, ventas@…) */
  email: string | null;
  /** Teléfono o PBX de la empresa */
  phone: string | null;
  /** Página de contacto o formulario */
  contact_url: string | null;
  /** 'SECOP II' | 'TED' | 'USAspending' | 'Contracts Finder' | 'Workana' | 'Freelancer.com' | 'Directorio' | 'Otro' */
  source: string;
  /** Página donde está la evidencia (obligatoria) */
  source_url: string;
  /** Por qué es prospecto, 1 frase */
  signal: string;
  recent_award: string | null;
  /** Qué ofrecerle, 1 frase */
  offer: string;
  service_line_id: number | null;
  confidence: CandidateConfidence;
  duplicate: { id: string; name: string; reason: DuplicateReason } | null;
  conflict_hint: string | null;
}

export interface ProspectSearchResponse {
  query: string;
  model: string;
  /** Búsquedas web que hizo el modelo */
  searches_used: number;
  remaining_today: number;
  candidates: ProspectCandidate[];
}

/** GET /api/prospecting/search/quota */
export interface SearchQuota {
  limit: number;
  used: number;
  remaining_today: number;
}

export interface ProspectingMemberSummary {
  member_id: string;
  code: string;
  full_name: string;
  color: string;
  owned_cold: number;
  ready: number;
  added_week: number;
  contacted_week: number;
}

export interface ProspectingSummary {
  deadline: DateString;
  goals: { ready_per_member: number; ready_total: number; weekly_new_contacts: number };
  members: ProspectingMemberSummary[];
  totals: { cold: number; ready: number; unassigned_cold: number; conflicts: number };
  message_check: { window: number; contacted: number; conversations: number; min_conversations: number; alert: boolean };
  stale_open_projects: Account[];
  missing: { key: QualificationKey; count: number }[];
}

export interface Contact {
  id: string;
  account_id: string;
  full_name: string;
  position: string | null;
  email: string | null;
  phone: string | null;
  linkedin: string | null;
  is_decision_maker: boolean;
  created_at: Timestamp;
}

export interface Activity {
  id: string;
  account_id: string | null;
  project_id: string | null;
  member_id: string | null;
  type: ActivityType;
  channel: ContactChannel | null;
  summary: string;
  from_status: LeadStatus | null;
  to_status: LeadStatus | null;
  occurred_at: Timestamp;
  created_at: Timestamp;
  member?: Member | null;
}

// ───────────── Proyectos ─────────────
export interface Project {
  id: string;
  account_id: string | null;
  name: string;
  description: string | null;
  status: ProjectStatus;
  package: PackageType;
  billing: BillingType;
  lead_id: string | null;
  sold_by_id: string | null;
  service_line_ids: number[];
  estimated_hours: Numeric | null;
  hourly_rate_cop: Numeric;
  direct_costs_cop: Numeric;
  amount_cop: Numeric | null;
  platform_fee_cop: Numeric;
  advance_paid: boolean;
  final_paid: boolean;
  start_date: DateString | null;
  due_date: DateString | null;
  delivered_at: DateString | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ProjectTask {
  id: string;
  project_id: string;
  title: string;
  status: TaskStatus;
  assignee_id: string | null;
  due_date: DateString | null;
  position: number;
  created_at: Timestamp;
  assignee?: Member | null;
}

export interface TimeEntry {
  id: string;
  project_id: string;
  member_id: string;
  hours: Numeric;
  worked_on: DateString;
  note: string | null;
  created_at: Timestamp;
  member?: Member | null;
}

export interface MessageTemplate {
  id: string;
  name: string;
  language: string;
  audience: string; // proyecto_abierto | taller | software | general
  body: string;
}

// ───────────── Plantillas editables y generador IA (CONTRACT.md) ─────────────
export const TEMPLATE_LANGUAGES = ["es", "en", "de"] as const;
export type TemplateLanguage = (typeof TEMPLATE_LANGUAGES)[number];
export const TEMPLATE_AUDIENCES = ["proyecto_abierto", "taller", "software", "general"] as const;
export type TemplateAudience = (typeof TEMPLATE_AUDIENCES)[number];

/** POST /api/templates (todo) · PATCH /api/templates/:id (parcial) */
export interface TemplateInput {
  name?: string; // 1–120
  language?: TemplateLanguage;
  audience?: TemplateAudience;
  body?: string; // 1–4000
}

export const MESSAGE_STEPS = ["primer_contacto", "seguimiento_1", "seguimiento_2"] as const;
export type MessageStep = (typeof MESSAGE_STEPS)[number];

/** POST /api/ai/message */
export interface GenerateMessageInput {
  account_id: string;
  step: MessageStep;
  channel?: ContactChannel;
  template_id?: string;
  language?: TemplateLanguage;
  instructions?: string; // ≤ 500
}

export interface GeneratedMessage {
  subject: string | null; // solo para correo
  body: string;
  language: TemplateLanguage;
  channel: ContactChannel;
  step: MessageStep;
  missing: string[]; // p. ej. "[nombre]"
  model: string;
}

// ───────────── Motor de IA por CLI (CONTRACT.md → "Motor de IA por CLI") ─────────────
export type AiEngine = "api" | "cli";
export type AiJobStatus = "pendiente" | "en_proceso" | "listo" | "error" | "vencido";
/** Estados intermedios que la web muestra mientras espera */
export type AiJobProgress = "pendiente" | "en_proceso";

/** 202 de POST /api/ai/message y /api/prospecting/search con motor `cli` */
export interface AiJobQueued {
  job_id: string;
  status: "pendiente";
  engine: "cli";
}

/** GET /api/ai/jobs/:id */
export interface AiJob<T = unknown> {
  id: string;
  kind: "mensaje" | "busqueda";
  status: AiJobStatus;
  created_at: Timestamp;
  started_at: Timestamp | null;
  finished_at: Timestamp | null;
  error: string | null;
  result: T | null;
}

export interface AiWorker {
  id: string;
  /** claude | antigravity | gemini | opencode | custom, o "principal+respaldo" (p. ej. claude+gemini) */
  engine: string;
  host: string | null;
  last_seen_at: Timestamp | null;
}

/** GET /api/ai/engine */
/** Motor de IA que cada integrante prefiere (GET/PUT /api/me/ai-engines). 'auto' = el orden del worker. */
export const AI_ENGINE_CHOICES = ["auto", "claude", "opencode", "gemini", "antigravity"] as const;
export type AiEngineChoice = (typeof AI_ENGINE_CHOICES)[number];

export interface AiEnginePrefs {
  busqueda: AiEngineChoice;
  mensaje: AiEngineChoice;
}

export interface AiEngineInfo {
  engine: AiEngine;
  online: boolean;
  workers: AiWorker[];
}

// ───────────── Formas compuestas de la API ─────────────
export interface StatusCount<S extends string> {
  status: S;
  count: number;
}

export interface AccountDetail extends Account {
  owner: Member | null;
  contacts: Contact[];
  activities: Activity[]; // con `member` embebido
  projects: (Project & { lead?: Member | null })[];
}

/** Tareas hechas / total; ratio 0–1 */
export interface ProjectProgress {
  done: number;
  total: number;
  ratio: number;
}

/** Respuesta de todos los DELETE */
export interface DeleteResult {
  ok: true;
  id: string;
}

export interface ProjectListItem extends Project {
  account: Pick<Account, "id" | "name"> | null;
  lead: Member | null;
  progress: ProjectProgress | null;
}

export interface SplitByMember {
  member_id: string;
  code: string;
  full_name: string;
  hours: Numeric;
  execution_cop: Numeric;
  commercial_cop: Numeric;
  total_cop: Numeric;
}

export interface ProjectSplit {
  net_cop: Numeric;
  fund_cop: Numeric;
  commercial_cop: Numeric;
  commercial_member_id: string | null;
  execution_cop: Numeric;
  total_hours: Numeric;
  by_member: SplitByMember[];
}

export interface ProjectQuote {
  estimated_hours: Numeric | null;
  hourly_rate_cop: Numeric;
  contingency: Numeric; // 1.2
  direct_costs_cop: Numeric;
  total_cop: Numeric;
  urgent_total_cop: Numeric; // ×1,3
}

export interface ProjectDetail extends Project {
  progress?: ProjectProgress | null;
  account: Pick<Account, "id" | "name"> | Account | null;
  lead: Member | null;
  sold_by: Member | null;
  tasks: ProjectTask[];
  time_entries: TimeEntry[];
  split: ProjectSplit | null;
  quote: ProjectQuote | null;
}

export interface Dashboard {
  pipeline: StatusCount<LeadStatus>[];
  funnel_month: {
    contacted: number;
    diagnostics: number;
    quotes: number;
    won: number;
    goals: { contacted: number; diagnostics: number; quotes: number; won: number };
  };
  followups_due: Account[];
  top_priority: Account[];
  projects_by_status: StatusCount<ProjectStatus>[];
  hours_month_by_member: { member_id: string; code: string; full_name: string; hours: Numeric }[];
  totals: { accounts: number; open_projects: number; revenue_cop: Numeric };
}

// ───────────── Cuerpos de petición ─────────────
export type AccountInput = Partial<
  Omit<
    Account,
    "id" | "status" | "created_at" | "updated_at" | "owner" | "last_contact_at" | "next_followup_at" | "qualification" | "import_batch_id"
  >
> & { name?: string };

export interface ImportRequest {
  source: string;
  file_name?: string;
  dry_run: boolean;
  rows: AccountInput[];
}

export interface StatusChangeInput {
  status: LeadStatus;
  note?: string;
  member_id?: string;
}

export interface ConvertInput {
  name: string;
  package?: PackageType;
  billing?: BillingType;
  lead_id?: string;
  sold_by_id?: string;
  amount_cop?: number;
  estimated_hours?: number;
  service_line_ids?: number[];
}

export type ContactInput = Partial<Omit<Contact, "id" | "account_id" | "created_at">> & { full_name?: string };

export interface ActivityInput {
  account_id?: string;
  project_id?: string;
  member_id?: string;
  type: ActivityType;
  channel?: ContactChannel;
  summary: string;
  occurred_at?: Timestamp;
}

/** Proyecto devuelto por create/update/status (con `account` {id,name} y `lead`) */
export interface ProjectWithRefs extends Project {
  account: Pick<Account, "id" | "name"> | null;
  lead: Member | null;
}

export type ProjectInput = Partial<
  Omit<Project, "id" | "created_at" | "updated_at" | "estimated_hours" | "hourly_rate_cop" | "direct_costs_cop" | "amount_cop" | "platform_fee_cop">
> & {
  estimated_hours?: number | null;
  hourly_rate_cop?: number;
  direct_costs_cop?: number;
  amount_cop?: number | null;
  platform_fee_cop?: number;
};

export type TaskInput = Partial<Omit<ProjectTask, "id" | "project_id" | "created_at">> & { title?: string };

export interface TimeEntryInput {
  member_id: string;
  hours: number;
  worked_on?: DateString;
  note?: string;
}

// ───────────── Notificaciones (CONTRACT.md · Notificaciones, migración 0006) ─────────────
export const NOTIFICATION_KINDS = ["asignado", "seguimiento", "tarea", "ia_listo", "ia_error", "motor_apagado"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface AppNotification {
  id: string;
  member_id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  /** Ruta interna de la web (p. ej. "/prospectos/<id>") */
  link: string | null;
  account_id: string | null;
  read_at: Timestamp | null;
  created_at: Timestamp;
}

/** GET /api/notifications */
export interface NotificationsResponse {
  items: AppNotification[];
  unread: number;
}
