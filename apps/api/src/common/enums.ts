// Valores idénticos a los enums de supabase/migrations/0001_schema.sql
export const ACCOUNT_KINDS = ['empresa', 'proyecto_abierto'] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export const LEAD_STATUSES = [
  'frio',
  'contactado',
  'seguimiento_1',
  'seguimiento_2',
  'respondio',
  'diagnostico',
  'cotizacion',
  'ganado',
  'perdido',
  'descartado',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const CONTACT_CHANNELS = ['correo', 'formulario', 'telefono', 'whatsapp', 'linkedin', 'plataforma'] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

export const ACTIVITY_TYPES = ['mensaje', 'llamada', 'correo', 'reunion', 'nota', 'cambio_estado', 'propuesta'] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const PROJECT_STATUSES = [
  'propuesta',
  'anticipo_pendiente',
  'en_curso',
  'revision',
  'entregado',
  'soporte',
  'cerrado',
  'cancelado',
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const BILLING_TYPES = ['proyecto_cerrado', 'mensualidad', 'bolsa_horas'] as const;
export type BillingType = (typeof BILLING_TYPES)[number];

export const PACKAGE_TYPES = ['flota_al_dia', 'taller_en_regla', 'llave_en_mano', 'a_medida'] as const;
export type PackageType = (typeof PACKAGE_TYPES)[number];

export const TASK_STATUSES = ['pendiente', 'en_progreso', 'hecho'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  frio: 'En frío',
  contactado: 'Contactado',
  seguimiento_1: 'Seguimiento 1 (día 3)',
  seguimiento_2: 'Seguimiento 2 (día 7)',
  respondio: 'Respondió',
  diagnostico: 'Diagnóstico',
  cotizacion: 'Cotización',
  ganado: 'Ganado',
  perdido: 'Perdido',
  descartado: 'Descartado',
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  propuesta: 'Propuesta',
  anticipo_pendiente: 'Anticipo pendiente',
  en_curso: 'En curso',
  revision: 'Revisión',
  entregado: 'Entregado',
  soporte: 'Soporte (15 días)',
  cerrado: 'Cerrado',
  cancelado: 'Cancelado',
};

/** Estados cerrados del embudo: no cuentan como prioridad activa. */
export const CLOSED_LEAD_STATUSES: readonly LeadStatus[] = ['ganado', 'perdido', 'descartado'];
/** Tipos de actividad que cuentan como contacto con la cuenta. */
export const CONTACT_ACTIVITY_TYPES: readonly ActivityType[] = ['mensaje', 'llamada', 'correo'];
/** Proyectos que ya no están abiertos. */
export const CLOSED_PROJECT_STATUSES: readonly ProjectStatus[] = ['cerrado', 'cancelado'];

/** Idiomas de plantillas y mensajes. */
export const MESSAGE_LANGUAGES = ['es', 'en', 'de'] as const;
export type MessageLanguage = (typeof MESSAGE_LANGUAGES)[number];

/** Público de una plantilla (`message_templates.audience`). */
export const TEMPLATE_AUDIENCES = ['proyecto_abierto', 'taller', 'software', 'general'] as const;
export type TemplateAudience = (typeof TEMPLATE_AUDIENCES)[number];

/** Paso del contacto en frío para el generador de mensajes. */
export const OUTREACH_STEPS = ['primer_contacto', 'seguimiento_1', 'seguimiento_2'] as const;
export type OutreachStep = (typeof OUTREACH_STEPS)[number];
