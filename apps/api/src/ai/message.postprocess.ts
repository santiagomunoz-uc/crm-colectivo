/** Validación y forma final del mensaje generado (motor `api` y trabajos del CLI). Funciones puras. */
import { ContactChannel, MessageLanguage } from '../common/enums';
import { GeneratedMessage } from './ai.dto';

/** Marcadores `[algo]` que quedaron en el texto. */
const PLACEHOLDER_RE = /\[[^\[\]\n]{1,60}\]/g;

export interface ParsedMessage {
  subject: string | null;
  body: string;
  missing: string[];
}

/** Valida el objeto que devolvió el modelo (API o CLI). null si no sirve. */
export function parseMessageObject(data: unknown): ParsedMessage | null {
  const obj = data as { subject?: unknown; body?: unknown; missing?: unknown } | null;
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || typeof obj.body !== 'string' || !obj.body.trim()) return null;
  const subject = typeof obj.subject === 'string' && obj.subject.trim() ? obj.subject.trim() : null;
  const missing = Array.isArray(obj.missing) ? obj.missing.filter((m): m is string => typeof m === 'string') : [];
  return { subject, body: obj.body.trim(), missing };
}

/** Forma final del contrato: asunto solo en correo y `missing` unido con los `[corchetes]` del texto. */
export function finalizeMessage(
  parsed: ParsedMessage,
  ctx: { channel: ContactChannel; language: MessageLanguage; step: GeneratedMessage['step']; model: string },
): GeneratedMessage {
  const subject = ctx.channel === 'correo' ? parsed.subject : null;
  const found = `${subject ?? ''}\n${parsed.body}`.match(PLACEHOLDER_RE) ?? [];
  const missing = [...new Set([...parsed.missing, ...found].map((s) => s.trim()).filter(Boolean))];
  return { subject, body: parsed.body, language: ctx.language, channel: ctx.channel, step: ctx.step, missing, model: ctx.model };
}

