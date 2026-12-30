/** Lectura de la salida del CLI: sobre JSON de Claude Code (`result`) y último objeto JSON válido del texto. */

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Fin (índice del `}`) del objeto que empieza en `start`, respetando cadenas; -1 si no cierra. */
function matchBrace(text: string, start: number): number {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const tryParse = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};

/** Último objeto JSON de nivel superior válido dentro del texto (tolera ```json, texto antes y después). */
export function extractLastJsonObject(text: string): Record<string, unknown> | null {
  const whole = tryParse(text.trim());
  if (isPlainObject(whole)) return whole;

  // 1) Recorrido de nivel superior: segmentos {…} balanceados que no están dentro de otro.
  const segments: [number, number][] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') continue;
    const end = matchBrace(text, i);
    if (end < 0) continue;
    segments.push([i, end]);
    i = end;
  }
  for (let k = segments.length - 1; k >= 0; k--) {
    const v = tryParse(text.slice(segments[k][0], segments[k][1] + 1));
    if (isPlainObject(v)) return v;
  }

  // 2) Respaldo (p. ej. una `{` suelta en la prosa antes del JSON): probar desde cada `{`, de la última a la primera,
  //    y quedarse con el objeto que termina más tarde (el más externo entre los que terminan ahí).
  let best: { start: number; end: number; value: Record<string, unknown> } | null = null;
  let tries = 0;
  for (let i = text.lastIndexOf('{'); i >= 0 && tries < 2000; i = i > 0 ? text.lastIndexOf('{', i - 1) : -1) {
    tries++;
    const end = matchBrace(text, i);
    if (end < 0) continue;
    if (best && end < best.end) continue;
    const v = tryParse(text.slice(i, end + 1));
    if (isPlainObject(v)) best = { start: i, end, value: v };
  }
  return best?.value ?? null;
}

export type ParsedOutput = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

/** Sobre de `claude -p --output-format json`: `{ type: 'result', result: '…', is_error, subtype }`. */
function envelope(v: unknown): { text: string; isError: boolean; subtype: string | null } | null {
  if (!isPlainObject(v) || typeof v.result !== 'string') return null;
  if (!('type' in v) && !('session_id' in v) && !('is_error' in v)) return null;
  return { text: v.result, isError: v.is_error === true, subtype: typeof v.subtype === 'string' ? v.subtype : null };
}

/** Sobre de `gemini --output-format json`: `{ response: '…', stats, error? }`. */
function geminiEnvelope(v: unknown): { text: string | null; error: string | null } | null {
  if (!isPlainObject(v) || !('stats' in v || 'response' in v)) return null;
  if (!('response' in v) && !('error' in v)) return null;
  const err = isPlainObject(v.error) ? String(v.error.type ?? v.error.code ?? 'error') : v.error ? 'error' : null;
  return { text: typeof v.response === 'string' ? v.response : null, error: err };
}

export function parseCliOutput(stdout: string): ParsedOutput {
  const trimmed = stdout.trim();
  if (!trimmed) return { ok: false, error: 'El CLI de IA no devolvió nada' };
  let text = trimmed;
  const whole = tryParse(trimmed);
  const env = envelope(whole);
  if (env) {
    if (env.isError || (env.subtype && env.subtype !== 'success')) {
      return { ok: false, error: `El CLI de IA informó un error (${(env.subtype ?? 'error').slice(0, 60)})` };
    }
    text = env.text;
  } else if (geminiEnvelope(whole)) {
    const g = geminiEnvelope(whole)!;
    if (g.error || g.text === null) return { ok: false, error: `El CLI de IA informó un error (${(g.error ?? 'sin respuesta').slice(0, 60)})` };
    text = g.text;
  } else if (isPlainObject(whole)) {
    return { ok: true, value: whole };
  }
  const obj = extractLastJsonObject(text);
  return obj ? { ok: true, value: obj } : { ok: false, error: 'La IA no devolvió un JSON válido' };
}
