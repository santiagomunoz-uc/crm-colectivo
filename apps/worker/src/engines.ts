/**
 * Motores del worker: con `AI_CLI` fijo, el principal (y el respaldo, si hay); con `AI_CLI=auto`, los que se detectan en el PC,
 * en el orden de cada tipo de trabajo. La detección no usa la red.
 */
import { AUTO_PRESETS, AutoPreset, CliPreset, JobKind, presetConfig, WorkerConfig } from './config';
import { OpencodeClient } from './opencode';
import { ResolvedCommand } from './resolve';

export interface Engine {
  /** Preajuste concreto (claude, opencode-app, antigravity…). */
  preset: CliPreset;
  /** Configuración con la que corre (cli = preset). */
  config: WorkerConfig;
  resolve: (command: string) => ResolvedCommand;
  /** Preajustes HTTP de OpenCode: cliente del servidor (se arranca al primer uso). */
  opencode?: () => Promise<OpencodeClient>;
  /** Ruta o URL para el log (nunca credenciales). */
  target: string;
}

export interface DetectDeps {
  /** Resuelve el ejecutable de un preajuste por trabajo; lanza si no está. */
  resolveCli: (preset: CliPreset) => ResolvedCommand;
  /** ¿Está instalada la app OpenCode Desktop? Devuelve su ejecutable o lanza. */
  detectOpencodeApp: () => string;
  /** Cliente perezoso del servidor de la app (solo se pide si la app está instalada). */
  opencodeAppClient: () => () => Promise<OpencodeClient>;
}

export interface Detection {
  engines: Engine[];
  /** Motivos en español de los que no se usan. */
  skipped: string[];
}

/** Gemini CLI ya no acepta cuentas personales de Google: solo con clave de API o proyecto de Google Cloud. */
export const geminiUsable = (env: NodeJS.ProcessEnv) =>
  !!(env.GEMINI_API_KEY?.trim() || env.GOOGLE_CLOUD_PROJECT?.trim() || env.GOOGLE_CLOUD_PROJECT_ID?.trim());

/** Detecta los motores usables en el PC (modo automático), en el orden de AUTO_PRESETS. */
export function detectEngines(config: WorkerConfig, sourceEnv: NodeJS.ProcessEnv, deps: DetectDeps): Detection {
  const engines: Engine[] = [];
  const skipped: string[] = [];
  const wanted = new Set<string>([...config.orders.busqueda, ...config.orders.mensaje]);
  const perJob = (preset: 'claude' | 'opencode' | 'gemini' | 'antigravity'): boolean => {
    try {
      const cmd = deps.resolveCli(preset);
      engines.push({ preset, config: presetConfig(config, preset), resolve: () => cmd, target: cmd.path });
      return true;
    } catch {
      return false;
    }
  };
  for (const preset of AUTO_PRESETS) {
    const inOrder = wanted.has(preset) || (preset === 'opencode-app' && wanted.has('opencode'));
    if (!inOrder) continue;
    if (preset === 'claude' && !perJob('claude')) skipped.push('claude: no está instalado');
    if (preset === 'opencode' && !perJob('opencode')) skipped.push('opencode: el CLI no está en el PATH');
    if (preset === 'opencode-app') {
      try {
        const exe = deps.detectOpencodeApp();
        engines.push({
          preset: 'opencode-app',
          config: presetConfig(config, 'opencode-app'),
          resolve: () => {
            throw new Error('Este preajuste no ejecuta un CLI');
          },
          opencode: deps.opencodeAppClient(),
          target: exe,
        });
      } catch {
        skipped.push('opencode-app: la app OpenCode Desktop no está instalada');
      }
    }
    if (preset === 'gemini') {
      if (!geminiUsable(sourceEnv)) skipped.push('gemini: sin GEMINI_API_KEY ni GOOGLE_CLOUD_PROJECT (la cuenta personal ya no sirve)');
      else if (!perJob('gemini')) skipped.push('gemini: no está instalado');
    }
    if (preset === 'antigravity' && !perJob('antigravity')) skipped.push('antigravity: la app no está instalada');
  }
  return { engines, skipped };
}

/** Motores de un tipo de trabajo según su orden. `opencode` toma el CLI si está y, si no, la app. */
export function chainFor(engines: Engine[], order: AutoPreset[]): Engine[] {
  const out: Engine[] = [];
  for (const name of order) {
    const pick =
      name === 'opencode'
        ? engines.find((e) => e.preset === 'opencode') ?? engines.find((e) => e.preset === 'opencode-app')
        : engines.find((e) => e.preset === name);
    if (pick && !out.includes(pick)) out.push(pick);
  }
  return out;
}

/** Motores que un integrante puede elegir en el CRM (`input.meta.engine` del trabajo). */
export const USER_ENGINES = ['claude', 'opencode', 'gemini', 'antigravity'] as const;
export type UserEngine = (typeof USER_ENGINES)[number];

export const isUserEngine = (v: unknown): v is UserEngine => typeof v === 'string' && (USER_ENGINES as readonly string[]).includes(v);

/**
 * Preferencia del usuario (modo automático): si su motor está entre los detectados, va primero y luego el orden normal sin él.
 * `note` es la línea para el log (o null si no hay preferencia válida).
 */
export function applyPreference(chain: Engine[], detected: Engine[], preference: unknown): { chain: Engine[]; note: string | null } {
  if (!isUserEngine(preference)) return { chain, note: null };
  const [pick] = chainFor(detected, [preference]);
  if (!pick) return { chain, note: `preferencia del usuario: ${preference} (no está disponible en este PC; se usa el orden automático)` };
  return { chain: [pick, ...chain.filter((e) => e !== pick)], note: `preferencia del usuario: ${preference}` };
}

/** Nombre para el latido: los motores en uso, en orden (p. ej. "claude+opencode-app+antigravity"). */
export function enginesLabel(chains: Engine[][]): string {
  const seen: string[] = [];
  for (const chain of chains) for (const e of chain) if (!seen.includes(e.preset)) seen.push(e.preset);
  return seen.join('+');
}

/** Tiempo de un intento: el de su tipo sin pasarse del que le queda al trabajo; Antigravity en búsqueda usa todo lo que queda. */
export function attemptTimeout(engine: Pick<Engine, 'preset' | 'config'>, kind: JobKind, remainingMs: number): number {
  if (engine.preset === 'antigravity' && kind === 'busqueda') return remainingMs;
  return Math.min(engine.config.timeouts[kind], remainingMs);
}
