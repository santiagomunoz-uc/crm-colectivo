// Constantes y cálculos de la fase de obtención de leads fríos (CONTRACT.md → "Prospección").
import { parseDate, startOfToday } from "./format";
import type {
  Account,
  AccountInput,
  AccountKind,
  CandidateConfidence,
  Contact,
  ContactChannel,
  DuplicateReason,
  ImportResultKind,
  ProspectCandidate,
  Qualification,
  QualificationKey,
} from "./types";
import { QUALIFICATION_KEYS } from "./types";

/** Semana 4 del plan: lista de 50 prospectos listos */
export const PROSPECTING_DEADLINE = "2027-01-29";
export const PROSPECTING_GOALS = { ready_per_member: 13, ready_total: 50, weekly_new_contacts: 3 } as const;
export const MESSAGE_CHECK = { window: 25, min_conversations: 3 } as const;
/** Máximo de filas por lote de importación */
export const MAX_IMPORT_ROWS = 500;

/** Fuentes del plan (valor guardado en `accounts.source` / `import_batches.source`) */
export const PROSPECT_SOURCES: { value: string; label: string }[] = [
  { value: "SECOP II", label: "SECOP II" },
  { value: "TED", label: "TED" },
  { value: "USAspending", label: "USAspending" },
  { value: "Contracts Finder", label: "Contracts Finder" },
  { value: "Workana", label: "Workana" },
  { value: "Freelancer.com", label: "Freelancer.com" },
  { value: "Directorio", label: "Directorio o sitio propio" },
  { value: "Red directa", label: "Red directa" },
  { value: "Otro", label: "Otro" },
];

/** Fuentes de proyectos abiertos (la cuenta nace como `proyecto_abierto`) */
export const OPEN_PROJECT_SOURCES = ["Workana", "Freelancer.com"];

export const QUALIFICATION_LABEL: Record<QualificationKey, string> = {
  senal: "Señal de compra",
  linea: "Encaja con una línea",
  canal: "Sabemos cómo contactarlo",
  responsable: "Tiene responsable",
  oferta: "Sabemos qué ofrecerle",
  decisor: "Sabemos quién decide",
};

export const DUPLICATE_REASON_LABEL: Record<DuplicateReason, string> = {
  nombre: "por nombre",
  dominio: "por dominio",
  enlace: "por enlace",
};

export const IMPORT_RESULT_LABEL: Record<ImportResultKind, string> = {
  nuevo: "Nuevo",
  duplicado: "Duplicado",
  invalido: "Inválido",
};

const filled = (v: string | null | undefined) => typeof v === "string" && v.trim() !== "";

/**
 * Misma regla que la API. Solo se usa si la respuesta no trae `qualification`
 * (API anterior a la migración 0003). Sin contactos, `decisor` cuenta como false.
 */
export function computeQualification(
  a: Pick<
    Account,
    "kind" | "recent_award" | "service_line_id" | "channel" | "email" | "phone" | "website" | "platform_url" | "owner_id" | "offer" | "conflict"
  >,
  contacts: Pick<Contact, "is_decision_maker">[] = [],
): Qualification {
  const ok: Record<QualificationKey, boolean> = {
    senal: a.kind === "proyecto_abierto" || filled(a.recent_award),
    linea: a.service_line_id != null,
    canal: a.channel != null && [a.email, a.phone, a.website, a.platform_url].some(filled),
    responsable: a.owner_id != null,
    oferta: filled(a.offer),
    decisor: contacts.some((c) => c.is_decision_maker),
  };
  const checks = QUALIFICATION_KEYS.map((key) => ({ key, label: QUALIFICATION_LABEL[key], ok: ok[key] }));
  return {
    score: checks.filter((c) => c.ok).length,
    ready: ok.canal && ok.responsable && ok.oferta && !a.conflict,
    checks,
  };
}

/** Calificación de la API o, si no viene, calculada aquí. */
export function qualificationOf(a: Account & { contacts?: Contact[] }): Qualification {
  return a.qualification ?? computeQualification(a, a.contacts ?? []);
}

/** Días enteros desde hoy hasta `date` (YYYY-MM-DD); negativo si ya pasó. */
export function daysUntil(date: string, now: Date = new Date()): number {
  const d = parseDate(date);
  if (!d) return 0;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / 86_400_000);
}

/** "Faltan 38 días" · "Vence mañana" · "Vence hoy" · "Venció hace 2 días" */
export function countdownText(date: string, now: Date = new Date()): string {
  const n = daysUntil(date, now);
  if (n > 1) return `Faltan ${n} días`;
  if (n === 1) return "Vence mañana";
  if (n === 0) return "Vence hoy";
  return n === -1 ? "Venció ayer" : `Venció hace ${-n} días`;
}

/** Días completos desde un timestamp (null si no hay fecha). */
export function daysSince(ts: string | null | undefined): number | null {
  const d = parseDate(ts);
  if (!d) return null;
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((startOfToday().getTime() - day.getTime()) / 86_400_000));
}

/** "Sin verificar" · "Verificado hoy" · "Verificado hace 1 día" · "Verificado hace N días" */
export function verifiedText(ts: string | null | undefined): string {
  const n = daysSince(ts);
  if (n === null) return "Sin verificar";
  if (n === 0) return "Verificado hoy";
  return `Verificado hace ${n} día${n === 1 ? "" : "s"}`;
}

// ───────────── Búsqueda de prospectos en internet con IA ─────────────

/** Fuente del lote que crea la pestaña Buscar */
export const AI_SEARCH_SOURCE = "Búsqueda IA";
export const SEARCH_QUERY_MIN = 10;
export const SEARCH_QUERY_MAX = 300;
export const SEARCH_RESULTS_MIN = 5;
export const SEARCH_RESULTS_MAX = 15;
export const SEARCH_RESULTS_DEFAULT = 10;
export const SEARCH_DAILY_LIMIT = 10;

/** Ejemplo de búsqueda: llena la caja y fija la línea de servicio (y el tipo, si aplica). */
export interface SearchExample {
  /** Línea de servicio (service_lines.id): 1 CAD · 2 Automatización · 3 Flotas · 4 SST · 5 Documentos · 6 Abierta. */
  line_id: number;
  query: string;
  kind?: AccountKind;
}

/**
 * Ejemplos por línea, uno por cada frente del colectivo. Cada uno trae una señal de compra
 * (contrato ganado, ampliación, obligación normativa, proyecto publicado) para que la IA
 * devuelva prospectos con motivo concreto de contacto.
 */
export const SEARCH_EXAMPLES: readonly SearchExample[] = [
  { line_id: 1, query: "Metalmecánicas y fabricantes de maquinaria en Bogotá y Cundinamarca que tercerizan diseño, planos de fabricación o rediseño de piezas" },
  { line_id: 1, kind: "proyecto_abierto", query: "Proyectos abiertos de SolidWorks, Inventor o planos de fabricación publicados esta semana en Workana o Freelancer.com" },
  { line_id: 2, query: "Plantas de alimentos, bebidas o empaques en Colombia que anunciaron ampliación o línea nueva este año y podrían automatizar con PLC o SCADA" },
  { line_id: 2, query: "Empresas que ganaron contratos en SECOP II de automatización, control o software industrial en los últimos 3 meses" },
  { line_id: 3, query: "Transportadoras de carga y pasajeros en Bogotá que ganaron contratos en SECOP este mes y necesitan mantenimiento de flota" },
  { line_id: 3, query: "Empresas con flotas o maquinaria amarilla en Colombia (construcción, minería, logística) que buscan proveedor de mantenimiento preventivo" },
  { line_id: 4, query: "Empresas medianas en Bogotá de manufactura o construcción que deben implementar o actualizar el SG-SST (Decreto 1072 y Resolución 0312)" },
  { line_id: 4, query: "Mineras, petroleras y agroindustrias en Boyacá, Meta, Casanare y Cesar que tramitan o renuevan permisos ante la CAR (vertimientos, emisiones, concesión de aguas)" },
  { line_id: 4, query: "Contratistas que ganaron obras viales o de acueducto con alcaldías y gobernaciones de Santander, Huila, Tolima o Córdoba y deben presentar PMA o PAGA" },
  { line_id: 4, kind: "proyecto_abierto", query: "Procesos abiertos en SECOP II de consultoría ambiental en municipios y corporaciones autónomas regionales fuera de Bogotá: PGIRS, monitoreos, estudios de impacto" },
  { line_id: 4, query: "Palmeras, arroceras, avícolas y porcícolas en Meta, Casanare, Antioquia y la Costa Caribe que necesitan plan de manejo ambiental, informes ICA o huella de carbono" },
  { line_id: 4, query: "Industrias y constructoras con requerimientos o procesos sancionatorios ambientales publicados por la CAR de su región este año" },
  { line_id: 5, query: "Contratistas que ganaron obras públicas en SECOP II y necesitan memorias de cálculo, planos récord o documentación técnica" },
  { line_id: 5, kind: "proyecto_abierto", query: "Licitaciones abiertas en SECOP II de estudios, diseños o interventoría de ingeniería mecánica e industrial" },
  { line_id: 6, query: "Empresas en España, México o Estados Unidos que contratan ingeniería mecánica remota con equipos de Latinoamérica" },
];

/** Nombres de las líneas sembradas, por si el catálogo aún no cargó. */
export const DEFAULT_SERVICE_LINES: readonly { id: number; name: string }[] = [
  { id: 1, name: "Diseño mecánico y CAD" },
  { id: 2, name: "Automatización y software" },
  { id: 3, name: "Mantenimiento y flotas" },
  { id: 4, name: "SST y ambiental" },
  { id: 5, name: "Proyectos y documentos" },
  { id: 6, name: "Línea abierta" },
];

/** Ejemplos agrupados por línea; la línea del integrante (según su rol) va primero. */
export function groupSearchExamples(
  lines: readonly { id: number; name: string }[],
  myRole?: string | null,
): { line: { id: number; name: string }; examples: SearchExample[] }[] {
  const groups = (lines.length > 0 ? lines : DEFAULT_SERVICE_LINES)
    .map((line) => ({ line, examples: SEARCH_EXAMPLES.filter((e) => e.line_id === line.id) }))
    .filter((g) => g.examples.length > 0);
  const role = (myRole ?? "").trim().toLowerCase();
  if (!role) return groups;
  const mine = groups.findIndex((g) => g.line.name.trim().toLowerCase() === role);
  if (mine > 0) groups.unshift(...groups.splice(mine, 1));
  return groups;
}

export const CONFIDENCE_LABEL: Record<CandidateConfidence, string> = {
  alta: "Confianza alta",
  media: "Confianza media",
  baja: "Confianza baja",
};

/** Candidato que se puede marcar por defecto: ni duplicado ni con posible conflicto. */
export const isCleanCandidate = (c: Pick<ProspectCandidate, "duplicate" | "conflict_hint">) => !c.duplicate && !c.conflict_hint;

/** Canal sugerido según el contacto que trajo la búsqueda: correo > teléfono > formulario. */
export function candidateChannel(c: Pick<ProspectCandidate, "kind" | "email" | "phone" | "contact_url">): ContactChannel | null {
  if (c.kind === "proyecto_abierto") return null;
  if (c.email) return "correo";
  if (c.phone) return "telefono";
  if (c.contact_url) return "formulario";
  return null;
}

/** El candidato trae al menos un canal para contactarlo. */
export const hasContact = (c: Pick<ProspectCandidate, "email" | "phone" | "contact_url">) => Boolean(c.email || c.phone || c.contact_url);

/**
 * Candidato de la búsqueda → fila de `POST /api/prospecting/import` (solo campos con valor).
 * Proyecto abierto de Workana/Freelancer.com: `platform` = la fuente y `platform_url` = la página de evidencia.
 * Con `conflict_hint` (si el integrante lo incluye igual) entra marcado con conflicto: nunca queda «listo».
 */
export function candidateToAccountInput(c: ProspectCandidate, ownerId: string | null | undefined): AccountInput {
  const isOpenPlatform = c.kind === "proyecto_abierto" && OPEN_PROJECT_SOURCES.includes(c.source);
  const isCompany = c.kind === "empresa";
  const row: Record<string, unknown> = {
    name: c.name.trim(),
    kind: c.kind,
    country: c.country,
    city: c.city,
    region: c.region,
    sector: c.sector,
    website: c.website,
    // El contacto solo aplica a empresas; un proyecto abierto se contacta por su plataforma.
    email: isCompany ? c.email : null,
    phone: isCompany ? c.phone : null,
    channel: candidateChannel(c),
    notes: isCompany && c.contact_url ? `Formulario de contacto: ${c.contact_url}` : null,
    source_url: c.source_url,
    recent_award: c.recent_award,
    offer: c.offer,
    service_line_id: c.service_line_id,
    owner_id: ownerId || null,
    platform: isOpenPlatform ? c.source : null,
    platform_url: isOpenPlatform ? c.source_url : null,
    conflict: c.conflict_hint ? true : null,
    conflict_note: c.conflict_hint || null,
  };
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) delete row[k];
  }
  return row as AccountInput;
}
