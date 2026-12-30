/** Token de DI del cliente de la Claude API (`Anthropic | null`; null = sin ANTHROPIC_API_KEY). */
export const ANTHROPIC_CLIENT = Symbol('ANTHROPIC_CLIENT');

export const AI_MODEL = 'claude-opus-5-5';
export const AI_MAX_TOKENS = 4000;
export const AI_FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export const AI_MESSAGES = {
  notConfigured: 'El generador con IA no está configurado',
  failed: 'No se pudo generar el mensaje; intenta de nuevo',
  busy: 'El generador está ocupado, intenta en un minuto',
  tooMany: 'Demasiadas generaciones seguidas; espera unos minutos',
} as const;

/** Salida estructurada del modelo. */
export const MESSAGE_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    subject: { type: ['string', 'null'] },
    body: { type: 'string' },
    missing: { type: 'array', items: { type: 'string' } },
  },
  required: ['subject', 'body', 'missing'],
  additionalProperties: false,
} as const;
