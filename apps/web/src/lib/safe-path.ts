/** Devuelve `next` solo si es una ruta interna ("/algo"); si no, `fallback`. Evita redirecciones abiertas. */
export function safeInternalPath(next: string | null | undefined, fallback: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  return next;
}
