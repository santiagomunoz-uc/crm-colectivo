import type {
  AccountKind,
  ActivityType,
  BillingType,
  ContactChannel,
  LeadStatus,
  MessageStep,
  PackageType,
  ProjectStatus,
  TaskStatus,
} from "./types";

// Etiquetas exactas de CONTRACT.md → "Textos de la interfaz"
export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  frio: "En frío",
  contactado: "Contactado",
  seguimiento_1: "Seguimiento 1 (día 3)",
  seguimiento_2: "Seguimiento 2 (día 7)",
  respondio: "Respondió",
  diagnostico: "Diagnóstico",
  cotizacion: "Cotización",
  ganado: "Ganado",
  perdido: "Perdido",
  descartado: "Descartado",
};

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  propuesta: "Propuesta",
  anticipo_pendiente: "Anticipo pendiente",
  en_curso: "En curso",
  revision: "Revisión",
  entregado: "Entregado",
  soporte: "Soporte (15 días)",
  cerrado: "Cerrado",
  cancelado: "Cancelado",
};

// Colores de estado (la UI los define; no están en el contrato)
export const LEAD_STATUS_COLOR: Record<LeadStatus, string> = {
  frio: "#6B7A99",
  contactado: "#3D5A8A",
  seguimiento_1: "#2A7F86",
  seguimiento_2: "#7A4E8A",
  respondio: "#E8793A",
  diagnostico: "#C9822B",
  cotizacion: "#B8572A",
  ganado: "#4E8A3A",
  perdido: "#A33B3B",
  descartado: "#8A8F99",
};

export const PROJECT_STATUS_COLOR: Record<ProjectStatus, string> = {
  propuesta: "#6B7A99",
  anticipo_pendiente: "#E8793A",
  en_curso: "#3D5A8A",
  revision: "#7A4E8A",
  entregado: "#2A7F86",
  soporte: "#C9822B",
  cerrado: "#4E8A3A",
  cancelado: "#8A8F99",
};

export const ACCOUNT_KIND_LABEL: Record<AccountKind, string> = {
  empresa: "Empresa",
  proyecto_abierto: "Proyecto abierto",
};

export const CHANNEL_LABEL: Record<ContactChannel, string> = {
  correo: "Correo",
  formulario: "Formulario web",
  telefono: "Teléfono",
  whatsapp: "WhatsApp",
  linkedin: "LinkedIn",
  plataforma: "Plataforma",
};

export const ACTIVITY_TYPE_LABEL: Record<ActivityType, string> = {
  mensaje: "Mensaje",
  llamada: "Llamada",
  correo: "Correo",
  reunion: "Reunión",
  nota: "Nota",
  cambio_estado: "Cambio de estado",
  propuesta: "Propuesta",
};

/** Tipos que el usuario puede registrar a mano en la ficha */
export const LOGGABLE_ACTIVITY_TYPES: ActivityType[] = ["mensaje", "llamada", "correo", "reunion", "nota"];

export const PACKAGE_LABEL: Record<PackageType, string> = {
  flota_al_dia: "Flota al día",
  taller_en_regla: "Taller en regla",
  llave_en_mano: "Llave en mano",
  a_medida: "A medida",
};

/** Líneas de servicio de cada paquete (CONTRACT.md) */
export const PACKAGE_LINES: Record<PackageType, number[]> = {
  flota_al_dia: [3, 4, 2],
  taller_en_regla: [4, 1, 2],
  llave_en_mano: [1, 5, 2, 4],
  a_medida: [],
};

export const BILLING_LABEL: Record<BillingType, string> = {
  proyecto_cerrado: "Proyecto cerrado",
  mensualidad: "Mensualidad",
  bolsa_horas: "Bolsa de horas",
};

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  pendiente: "Pendiente",
  en_progreso: "En progreso",
  hecho: "Hecho",
};

export const REGIONS = ["Colombia", "Latinoamérica", "Europa", "EE. UU. y Canadá", "No visible"] as const;

export const AUDIENCE_LABEL: Record<string, string> = {
  proyecto_abierto: "Proyecto abierto",
  taller: "Taller",
  software: "Software",
  general: "General",
};

/** Paso del contacto en frío para el generador de mensajes */
export const MESSAGE_STEP_LABEL: Record<MessageStep, string> = {
  primer_contacto: "Primer contacto",
  seguimiento_1: "Seguimiento 1 · día 3",
  seguimiento_2: "Seguimiento 2 · día 7",
};

export const LANGUAGE_LABEL: Record<string, string> = {
  es: "Español",
  en: "Inglés",
  de: "Alemán",
};

// Respaldo de colores si la API aún no responde (CONTRACT.md)
export const MEMBER_COLOR_FALLBACK: Record<string, string> = {
  JP: "#2A7F86",
  SM: "#E8793A",
  SO: "#3D5A8A",
  MO: "#4E8A3A",
};

export const SERVICE_LINE_FALLBACK: { id: number; name: string; color: string }[] = [
  { id: 1, name: "Diseño mecánico y CAD", color: "#2A7F86" },
  { id: 2, name: "Automatización y software", color: "#E8793A" },
  { id: 3, name: "Mantenimiento y flotas", color: "#3D5A8A" },
  { id: 4, name: "SST y ambiental", color: "#4E8A3A" },
  { id: 5, name: "Proyectos y documentos", color: "#7A4E8A" },
  { id: 6, name: "Línea abierta", color: "#6B7A99" },
];

/** Meta mensual del embudo (CONTRACT.md) */
export const FUNNEL_GOALS = { contacted: 50, diagnostics: 10, quotes: 3, won: 1 } as const;

/** Tarifa mínima por hora (CONTRACT.md) */
export const MIN_HOURLY_RATE_COP = 42000;

export const OPEN_PROJECT_STATUSES: ProjectStatus[] = [
  "propuesta",
  "anticipo_pendiente",
  "en_curso",
  "revision",
  "entregado",
  "soporte",
];

// ── Contraste (WCAG 2.x) ─────────────────────────────────────────────
// Los colores base (marca, estados, líneas, integrantes) se quedan para puntos, bordes y barras.
// Para TEXTO sobre fondo claro tintado y para RELLENOS con texto blanco se usan estas variantes
// oscurecidas, verificadas ≥ 4.5:1 (ver labels.test.ts).

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as [number, number, number];
}

function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** Luminancia relativa WCAG. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Relación de contraste WCAG entre dos colores hex. */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Mezcla `fg` con opacidad `alpha` sobre `bg` (como `${color}1F` sobre un fondo). */
export function mixHex(fg: string, alpha: number, bg: string): string {
  const f = hexToRgb(fg);
  const b = hexToRgb(bg);
  return rgbToHex(f.map((c, i) => c * alpha + b[i] * (1 - alpha)) as [number, number, number]);
}

/** Opacidad del fondo tintado de chips y badges (`1F` ≈ 12 %). */
export const TINT_ALPHA = 0x1f / 255;
/** Fondo de página más oscuro sobre el que se pintan badges (gris de página). */
const PAGE_BG = "#F5F6F8";

function darken(hex: string, ok: (candidate: string) => boolean): string {
  let rgb = hexToRgb(hex);
  let out = rgbToHex(rgb);
  for (let i = 0; i < 40 && !ok(out); i++) {
    rgb = rgb.map((c) => c * 0.96) as [number, number, number];
    out = rgbToHex(rgb);
  }
  return out;
}

/** Texto oscurecido por color base: legible sobre el propio color al 12 % encima de blanco o gris de página. */
export const TEXT_COLOR: Record<string, string> = {
  "#6B7A99": "#59657F", // frío · propuesta · línea 6
  "#3D5A8A": "#3D5A8A", // contactado · en curso · línea 3 (ya cumple)
  "#2A7F86": "#256E75", // seguimiento 1 · entregado · línea 1 · JP
  "#7A4E8A": "#7A4E8A", // seguimiento 2 · revisión · línea 5 (ya cumple)
  "#E8793A": "#9E5227", // respondió · anticipo · línea 2 · SM
  "#C9822B": "#8F5C1F", // diagnóstico · soporte
  "#B8572A": "#A04C25", // cotización
  "#4E8A3A": "#407130", // ganado · cerrado · línea 4 · MO
  "#A33B3B": "#A33B3B", // perdido (ya cumple)
  "#8A8F99": "#63676E", // descartado · cancelado · sin color
};

/** Relleno para texto blanco (avatares, chips activos): ≥ 4.5:1 con blanco. */
export const FILL_COLOR: Record<string, string> = {
  "#E8793A": "#B4531F", // SM / naranja marca → brand-strong
  "#4E8A3A": "#407130", // MO
  "#8A8F99": "#63676E", // sin asignar / respaldo
  "#6B7A99": "#59657F",
  "#C9822B": "#8F5C1F",
  "#B8572A": "#A04C25",
};

const textOk = (base: string) => (c: string) =>
  contrastRatio(c, mixHex(base, TINT_ALPHA, PAGE_BG)) >= 4.6 && contrastRatio(c, mixHex(base, TINT_ALPHA, "#FFFFFF")) >= 4.6;
const fillOk = (c: string) => contrastRatio("#FFFFFF", c) >= 4.6;

/** Color de texto legible para un color base (mapa verificado; si es desconocido, se oscurece hasta cumplir). */
export function textColorFor(base: string | null | undefined): string {
  const key = (base || "#8A8F99").toUpperCase();
  return TEXT_COLOR[key] ?? darken(key, textOk(key));
}

/** Relleno legible con texto blanco para un color base. */
export function fillColorFor(base: string | null | undefined): string {
  const key = (base || "#8A8F99").toUpperCase();
  return FILL_COLOR[key] ?? darken(key, fillOk);
}

export const LEAD_STATUS_TEXT_COLOR = Object.fromEntries(
  Object.entries(LEAD_STATUS_COLOR).map(([k, v]) => [k, textColorFor(v)]),
) as Record<LeadStatus, string>;

export const PROJECT_STATUS_TEXT_COLOR = Object.fromEntries(
  Object.entries(PROJECT_STATUS_COLOR).map(([k, v]) => [k, textColorFor(v)]),
) as Record<ProjectStatus, string>;
