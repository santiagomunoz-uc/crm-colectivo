/** Motor de IA que cada integrante elige en el CRM. Se guarda en `user_metadata.ai_engines` de su usuario de Supabase Auth. */
export const AI_ENGINE_CHOICES = ['auto', 'claude', 'opencode', 'gemini', 'antigravity'] as const;
export type AiEngineChoice = (typeof AI_ENGINE_CHOICES)[number];

export interface AiEnginePrefs {
  busqueda: AiEngineChoice;
  mensaje: AiEngineChoice;
}

export const DEFAULT_AI_ENGINES: AiEnginePrefs = { busqueda: 'auto', mensaje: 'auto' };

const isChoice = (v: unknown): v is AiEngineChoice => typeof v === 'string' && (AI_ENGINE_CHOICES as readonly string[]).includes(v);

/** Lee la preferencia guardada; cualquier valor desconocido vuelve a 'auto'. */
export function normalizeAiEngines(raw: unknown): AiEnginePrefs {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    busqueda: isChoice(o.busqueda) ? o.busqueda : DEFAULT_AI_ENGINES.busqueda,
    mensaje: isChoice(o.mensaje) ? o.mensaje : DEFAULT_AI_ENGINES.mensaje,
  };
}
