/** Lector mínimo de archivos `.env` (sin dependencias). Nunca imprime valores. */
import { existsSync, readFileSync } from 'node:fs';

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2];
    const q = value[0];
    if ((q === '"' || q === "'") && value.length >= 2 && value.endsWith(q)) {
      value = value.slice(1, -1);
      if (q === '"') value = value.replace(/\\n/g, '\n').replace(/\\"/g, '"');
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    out[m[1]] = value;
  }
  return out;
}

/**
 * Carga los archivos en orden (los posteriores ganan) sin pisar variables que ya estén en `target`.
 * Devuelve las rutas que existían.
 */
export function loadEnvFiles(paths: string[], target: NodeJS.ProcessEnv = process.env): string[] {
  const merged: Record<string, string> = {};
  const loaded: string[] = [];
  for (const p of paths) {
    if (!existsSync(p)) continue;
    Object.assign(merged, parseEnv(readFileSync(p, 'utf8')));
    loaded.push(p);
  }
  for (const [k, v] of Object.entries(merged)) if (target[k] === undefined) target[k] = v;
  return loaded;
}
