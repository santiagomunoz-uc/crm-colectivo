/**
 * Localiza el ejecutable del CLI sin usar shell. En Windows:
 * - busca en PATH con PATHEXT;
 * - si no está, prueba las rutas conocidas de instalación (Claude Code de VS Code / app de escritorio, opencode);
 * - los shims `.cmd` de npm se traducen al script o binario real (spawn sin shell no puede ejecutar `.cmd`).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, resolve as resolvePath } from 'node:path';
import { CliPreset } from './config';

export interface ResolvedCommand {
  /** Ejecutable a lanzar (con spawn sin shell). */
  file: string;
  /** Argumentos previos a los del preajuste (p. ej. el script de un shim de npm). */
  prefixArgs: string[];
  /** Ruta encontrada (la que se muestra en el log). */
  path: string;
}

export interface ResolveOptions {
  env: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  /** Node con el que se ejecutan los scripts de shims (por defecto el actual). */
  nodePath?: string;
}

export class CliNotFoundError extends Error {}

const isFile = (p: string) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};
const listDirs = (p: string): string[] => {
  try {
    return readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
};

/** Versión `x.y.z` dentro de un texto, para ordenar (mayor primero). */
export function versionOf(name: string): number[] | null {
  const m = name.match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
export function compareVersions(a: number[] | null, b: number[] | null): number {
  if (!a || !b) return a ? 1 : b ? -1 : 0;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Busca `name` en PATH (con PATHEXT en Windows). */
export function findOnPath(name: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string | null {
  const pathVar = env.PATH ?? env.Path ?? '';
  const sep = platform === 'win32' ? ';' : delimiter;
  const exts =
    platform === 'win32'
      ? ['', ...(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase())]
      : [''];
  for (const dir of pathVar.split(sep).filter(Boolean)) {
    for (const ext of exts) {
      if (platform === 'win32' && ext === '' && !/\.[a-z0-9]+$/i.test(name)) continue;
      const p = join(dir, name + ext);
      if (isFile(p)) return p;
    }
  }
  return null;
}

/** Candidatos conocidos de Claude Code en Windows, el de versión más alta primero. */
export function claudeCandidates(env: NodeJS.ProcessEnv): string[] {
  const found: { path: string; version: number[] | null }[] = [];
  const home = env.USERPROFILE ?? env.HOME;
  if (home) {
    const ext = join(home, '.vscode', 'extensions');
    for (const d of listDirs(ext).filter((n) => n.toLowerCase().startsWith('anthropic.claude-code-'))) {
      const p = join(ext, d, 'resources', 'native-binary', 'claude.exe');
      if (isFile(p)) found.push({ path: p, version: versionOf(d) });
    }
  }
  if (env.LOCALAPPDATA) {
    const base = join(env.LOCALAPPDATA, 'Claude-Data');
    for (const inst of listDirs(base)) {
      const cc = join(base, inst, 'claude-code');
      for (const ver of listDirs(cc)) {
        for (const build of listDirs(join(cc, ver))) {
          const p = join(cc, ver, build, 'claude.exe');
          if (isFile(p)) found.push({ path: p, version: versionOf(ver) });
        }
      }
    }
  }
  return found.sort((a, b) => compareVersions(b.version, a.version)).map((f) => f.path);
}

export function opencodeCandidates(env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  if (env.APPDATA) out.push(join(env.APPDATA, 'npm', 'opencode.cmd'));
  const home = env.USERPROFILE ?? env.HOME;
  if (home) out.push(join(home, '.opencode', 'bin', 'opencode.exe'), join(home, '.bun', 'bin', 'opencode.exe'));
  return out.filter(isFile);
}

export function geminiCandidates(env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  if (env.APPDATA) out.push(join(env.APPDATA, 'npm', 'gemini.cmd'));
  return out.filter(isFile);
}

/**
 * Traduce un shim `.cmd` de npm (cmd-shim) al programa real. Devuelve null si no lo reconoce.
 * Formas: `"%_prog%"  "%dp0%\node_modules\pkg\cli.js" %*` (script de Node) o `"%dp0%\node_modules\pkg\bin\x.exe" %*`.
 */
export function parseCmdShim(shimPath: string, nodePath: string): ResolvedCommand | null {
  let text: string;
  try {
    text = readFileSync(shimPath, 'utf8');
  } catch {
    return null;
  }
  const dir = dirname(shimPath);
  const abs = (rel: string) => resolvePath(dir, rel.replace(/^[\\/]+/, ''));
  const viaProg = text.match(/"%_prog%"\s+"%dp0%([^"]+)"\s+%\*/i);
  if (viaProg) {
    const script = abs(viaProg[1]);
    if (!existsSync(script)) return null;
    // `_prog` es node (o node.exe junto al shim).
    const localNode = join(dir, 'node.exe');
    return { file: existsSync(localNode) ? localNode : nodePath, prefixArgs: [script], path: shimPath };
  }
  const direct = text.match(/"%dp0%([^"]+\.exe)"\s+%\*/i);
  if (direct) {
    const exe = abs(direct[1]);
    return existsSync(exe) ? { file: exe, prefixArgs: [], path: shimPath } : null;
  }
  return null;
}

/** Ruta → comando ejecutable sin shell. */
export function toCommand(path: string, opts: ResolveOptions): ResolvedCommand {
  const platform = opts.platform ?? process.platform;
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(path)) {
    const shim = parseCmdShim(path, opts.nodePath ?? process.execPath);
    if (!shim) {
      throw new CliNotFoundError(
        `No se puede ejecutar ${path} sin shell. Pon en AI_CLI_PATH la ruta al .exe o al script .js del CLI.`,
      );
    }
    return shim;
  }
  if (/\.(c|m)?js$/i.test(path)) return { file: opts.nodePath ?? process.execPath, prefixArgs: [path], path };
  return { file: path, prefixArgs: [], path };
}

/** Antigravity: el "language server" de la app de escritorio trae la orden `agentapi` (no hay CLI aparte). */
export function antigravityCandidates(env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  if (env.LOCALAPPDATA) out.push(join(env.LOCALAPPDATA, 'Programs', 'antigravity', 'resources', 'bin', 'language_server.exe'));
  return out.filter(isFile);
}

const HOW_TO: Record<'claude' | 'gemini' | 'opencode' | 'antigravity' | 'custom', string> = {
  claude:
    'No se encontró Claude Code. Instálalo (npm i -g @anthropic-ai/claude-code) o pon en AI_CLI_PATH la ruta absoluta a claude.exe ' +
    '(apps/worker/.env).',
  gemini:
    'No se encontró Gemini CLI (Antigravity no lo trae). Instálalo con "npm i -g @google/gemini-cli" y corre "gemini" una vez para ' +
    'iniciar sesión, o pon en AI_CLI_PATH la ruta absoluta a gemini.cmd (apps/worker/.env). Con una cuenta personal de Google ' +
    'usa AI_CLI=antigravity.',
  antigravity:
    'No se encontró Antigravity. Instala la app de escritorio (https://antigravity.google) o pon en AI_CLI_PATH la ruta absoluta a ' +
    'resources\\bin\\language_server.exe de la app (apps/worker/.env).',
  opencode:
    'No se encontró el CLI de opencode (la app de escritorio no lo trae). Instálalo con "npm i -g opencode-ai" o pon en AI_CLI_PATH ' +
    'la ruta absoluta a opencode.exe (apps/worker/.env). Con solo la app de escritorio usa AI_CLI=opencode-app.',
  custom: 'No se encontró el comando de AI_CLI_COMMAND. Usa una ruta absoluta o revisa el PATH.',
};

const howTo = (p: CliPreset) => (p === 'claude' || p === 'gemini' || p === 'opencode' || p === 'antigravity' ? HOW_TO[p] : HOW_TO.custom);

/**
 * Orden: `AI_CLI_PATH` → el nombre en PATH → rutas conocidas (Windows). Lanza `CliNotFoundError` con la ayuda en español.
 */
export function resolveCli(preset: CliPreset, name: string, cliPath: string | null, opts: ResolveOptions): ResolvedCommand {
  const platform = opts.platform ?? process.platform;
  if (cliPath) {
    if (!isFile(cliPath)) throw new CliNotFoundError(`AI_CLI_PATH no existe o no es un archivo: ${cliPath}`);
    return toCommand(cliPath, opts);
  }
  if (isAbsolute(name)) {
    if (!isFile(name)) throw new CliNotFoundError(howTo(preset));
    return toCommand(name, opts);
  }
  // En el PATH "antigravity" es el lanzador del editor, no el servidor con agentapi: solo la ruta de instalación.
  if (preset === 'antigravity') {
    const found = antigravityCandidates(opts.env)[0];
    if (found) return toCommand(found, opts);
    throw new CliNotFoundError(howTo(preset));
  }
  const onPath = findOnPath(name, opts.env, platform);
  if (onPath) return toCommand(onPath, opts);
  if (platform === 'win32') {
    const known =
      preset === 'claude' ? claudeCandidates(opts.env) : preset === 'gemini' ? geminiCandidates(opts.env) : preset === 'opencode' ? opencodeCandidates(opts.env) : [];
    for (const p of known) {
      try {
        return toCommand(p, opts);
      } catch {
        /* siguiente candidato */
      }
    }
  }
  throw new CliNotFoundError(howTo(preset));
}
