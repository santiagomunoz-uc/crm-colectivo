export const AI_RATE_LIMIT = { max: 20, windowMs: 10 * 60_000 } as const;

/**
 * Límite simple en memoria por integrante (ventana deslizante).
 * OJO: en Vercel (serverless) cada instancia tiene su propio contador y se pierde al reciclarse:
 * es un freno contra clics repetidos, no un límite global.
 */
export class GenerationRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max: number = AI_RATE_LIMIT.max,
    private readonly windowMs: number = AI_RATE_LIMIT.windowMs,
  ) {}

  /** Registra un uso; devuelve false si ya se alcanzó el límite (y no lo registra). */
  take(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}
