/** Motor de IA (CONTRACT.md · Motor de IA por CLI). */
export type AiEngine = 'api' | 'cli';

/** Token de DI del motor elegido. Las pruebas lo reemplazan para cambiar de motor. */
export const AI_ENGINE = Symbol('AI_ENGINE');

/** `AI_ENGINE=cli|api`; sin valor válido → `api` si hay `ANTHROPIC_API_KEY`, si no `cli`. */
export function resolveEngine(raw: string | undefined | null, apiKey: string | undefined | null): AiEngine {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === 'api' || v === 'cli') return v;
  return apiKey && apiKey.trim() ? 'api' : 'cli';
}

export const AI_JOB_KINDS = ['mensaje', 'busqueda'] as const;
export type AiJobKind = (typeof AI_JOB_KINDS)[number];
export type AiJobStatus = 'pendiente' | 'en_proceso' | 'listo' | 'error' | 'vencido';

/** Respuesta 202 al encolar. */
export interface EnqueuedJob {
  job_id: string;
  status: 'pendiente';
  engine: 'cli';
}

export function isEnqueued(v: unknown): v is EnqueuedJob {
  return !!v && typeof v === 'object' && typeof (v as EnqueuedJob).job_id === 'string' && (v as EnqueuedJob).engine === 'cli';
}

export const PENDING_TIMEOUT_MS = 3 * 60_000;
/** En proceso: el worker se da hasta 7 min en búsquedas (varios motores seguidos); 8 min deja margen. */
export const RUNNING_TIMEOUT_MS = 8 * 60_000;
export const WORKER_ONLINE_MS = 60_000;

export const AI_JOB_MESSAGES = {
  expired: 'El motor de IA no respondió. Revisa que el worker esté encendido.',
  unreadable: 'La IA devolvió una respuesta que no se pudo leer; intenta de nuevo',
  notFound: 'Trabajo no encontrado',
} as const;
