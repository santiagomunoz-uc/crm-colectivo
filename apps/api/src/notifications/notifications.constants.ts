export const NOTIFICATION_KINDS = ['asignado', 'seguimiento', 'tarea', 'ia_listo', 'ia_error', 'motor_apagado'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Columnas que devuelve la API (igual a la tabla `notifications` sin `dedupe_key`). */
export const NOTIFICATION_COLUMNS = 'id, member_id, kind, title, body, link, account_id, read_at, created_at';

export const NOTIFICATIONS_DEFAULT_LIMIT = 30;
export const NOTIFICATIONS_MAX_LIMIT = 100;
/** Ventana del barrido de trabajos de IA terminados sin notificación. */
export const JOB_SWEEP_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface NotificationView {
  id: string;
  member_id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  link: string | null;
  account_id: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotifyInput {
  kind: NotificationKind;
  title: string;
  body?: string | null;
  link?: string | null;
  account_id?: string | null;
  /** Misma clave para el mismo integrante → no se repite. */
  dedupe_key?: string | null;
}

/** Trabajo de IA en estado terminal (lo mínimo para armar su notificación). */
export interface JobForNotification {
  id: string;
  kind: 'mensaje' | 'busqueda';
  status: string;
  error: string | null;
  input?: { meta?: Record<string, unknown> } | null;
}
