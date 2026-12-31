import { hostname, homedir } from 'node:os';
import { join } from 'node:path';

export const CLI_PRESETS = ['claude', 'gemini', 'opencode', 'antigravity', 'opencode-app', 'opencode-server', 'custom'] as const;
/** Preajustes que hablan con un servidor de OpenCode por HTTP (no ejecutan un CLI por trabajo). */
export const HTTP_PRESETS = ['opencode-app', 'opencode-server'] as const;
export const isHttpPreset = (p: string): p is (typeof HTTP_PRESETS)[number] => (HTTP_PRESETS as readonly string[]).includes(p);
export const isOpencodeFamily = (p: string) => p === 'opencode' || isHttpPreset(p);
export type CliPreset = (typeof CLI_PRESETS)[number];
/** Preajustes que sirven de respaldo (`AI_CLI_RESPALDO`): solo los que ejecutan un CLI por trabajo. */
export const BACKUP_PRESETS = ['claude', 'gemini', 'opencode', 'antigravity'] as const;
export type BackupPreset = (typeof BACKUP_PRESETS)[number];
export type JobKind = 'mensaje' | 'busqueda';
/** `AI_CLI=auto` (por defecto): el worker detecta los motores del PC y los prueba en orden por tipo de trabajo. */
export type CliSetting = CliPreset | 'auto';
/** Motores que puede usar el modo automático. En los órdenes, `opencode` vale por el CLI o por la app de escritorio. */
export const AUTO_PRESETS = ['claude', 'opencode', 'opencode-app', 'gemini', 'antigravity'] as const;
export type AutoPreset = (typeof AUTO_PRESETS)[number];
/** Primero los que se pueden limitar a herramientas web; Antigravity al final (no se puede limitar y es lento). */
export const DEFAULT_ORDER: Record<JobKind, AutoPreset[]> = {
  busqueda: ['claude', 'opencode', 'gemini', 'antigravity'],
  mensaje: ['claude', 'opencode', 'gemini', 'antigravity'],
};
/** Tiempo total de un trabajo sumando todos los intentos (la API lo vence a los 8 min en proceso). */
export const JOB_BUDGET_MS: Record<JobKind, number> = { mensaje: 3 * 60_000, busqueda: 7 * 60_000 };

/** Lista separada por comas → orden validado (sin repetidos). */
export function parseOrder(raw: string | undefined, name: string, fallback: AutoPreset[]): AutoPreset[] {
  const t = (raw ?? '').trim();
  if (!t) return [...fallback];
  const out: AutoPreset[] = [];
  for (const part of t.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    if (!(AUTO_PRESETS as readonly string[]).includes(part)) {
      throw new Error(`${name} solo acepta claude, opencode, opencode-app, gemini y antigravity separados por coma (llegó "${part}").`);
    }
    if (!out.includes(part as AutoPreset)) out.push(part as AutoPreset);
  }
  if (!out.length) throw new Error(`${name} está vacío.`);
  return out;
}

export interface WorkerConfig {
  supabaseUrl: string;
  supabaseKey: string;
  cli: CliSetting;
  /** Orden de motores por tipo de trabajo en modo automático (`AI_CLI_ORDEN_BUSQUEDA` / `AI_CLI_ORDEN_MENSAJE`). */
  orders: Record<JobKind, AutoPreset[]>;
  /** CLI de respaldo (`AI_CLI_RESPALDO`): se usa una vez si el principal falla; null = sin respaldo. */
  cliBackup: BackupPreset | null;
  /** Ruta absoluta al ejecutable (`AI_CLI_PATH`); vacío = buscarlo. */
  cliPath: string | null;
  /** Comando completo para `custom`. */
  command: string | null;
  argsMensaje: string | null;
  argsBusqueda: string | null;
  workerId: string;
  /** Carpeta de configuración propia de Claude Code (cuenta personal o del colectivo, nunca la de trabajo). */
  claudeConfigDir: string;
  /** Pasar ANTHROPIC_* / CLAUDE_* del entorno al CLI (por defecto no). */
  passAnthropicEnv: boolean;
  opencodeModel: string | null;
  /** `gemini`: modelo opcional (`-m`), p. ej. gemini-2.5-flash. */
  geminiModel: string | null;
  /** `antigravity`: modelo de `agentapi new-conversation --model` (flash_lite | flash | pro | id); por defecto flash. */
  antigravityModel: string;
  /** `opencode-server`: URL del `opencode serve` y credenciales Basic (usuario por defecto "opencode"). */
  opencodeUrl: string | null;
  opencodeUsername: string;
  opencodePassword: string | null;
  /** `opencode-app`: carpeta de OpenCode Desktop (por defecto %LOCALAPPDATA%\Programs\@opencode-aidesktop). */
  opencodeAppDir: string | null;
  /** Variables extra que se pasan al CLI (`AI_CLI_ENV_PASS`, separadas por coma). */
  envPass: string[];
  /** `flag` = el prompt de sistema va en `--append-system-prompt`; `stdin` = antepuesto al prompt. */
  systemMode: 'flag' | 'stdin';
  timeouts: Record<JobKind, number>;
}

const blank = (v: string | undefined) => {
  const t = (v ?? '').trim();
  return t ? t : null;
};

export function defaultWorkerId(): string {
  return `pc-${hostname()}`.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 60);
}

/** `AI_CLAUDE_CONFIG_DIR=sistema`: usar la sesión normal de Claude Code del PC (no se define CLAUDE_CONFIG_DIR). */
export const usesSystemClaudeProfile = (dir: string) => /^(sistema|system|default)$/i.test(dir.trim());

export function defaultClaudeConfigDir(env: NodeJS.ProcessEnv): string {
  return join(env.USERPROFILE || env.HOME || homedir(), '.claude-colectivo');
}

/** Lee la configuración; lanza un error en español si falta algo. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, opts: { requireDb?: boolean } = {}): WorkerConfig {
  const supabaseUrl = blank(env.SUPABASE_URL) ?? '';
  const supabaseKey = blank(env.SUPABASE_SERVICE_ROLE_KEY) ?? '';
  if ((opts.requireDb ?? true) && (!supabaseUrl || !supabaseKey)) {
    throw new Error('Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY (se leen de apps/api/.env).');
  }
  const cli = (blank(env.AI_CLI) ?? 'auto').toLowerCase();
  if (cli !== 'auto' && !(CLI_PRESETS as readonly string[]).includes(cli)) {
    throw new Error(`AI_CLI debe ser auto, claude, gemini, opencode, antigravity, opencode-app, opencode-server o custom (llegó "${cli}").`);
  }
  const opencodeUrl = blank(env.AI_OPENCODE_URL);
  if (cli === 'opencode-server' && !opencodeUrl) throw new Error('Con AI_CLI=opencode-server hay que definir AI_OPENCODE_URL (p. ej. http://127.0.0.1:4096).');
  const command = blank(env.AI_CLI_COMMAND);
  if (cli === 'custom' && !command) throw new Error('Con AI_CLI=custom hay que definir AI_CLI_COMMAND.');
  const systemMode = (blank(env.AI_CLI_SYSTEM_MODE) ?? (cli === 'claude' ? 'flag' : 'stdin')).toLowerCase();
  const backup = blank(env.AI_CLI_RESPALDO)?.toLowerCase() ?? null;
  if (backup && !(BACKUP_PRESETS as readonly string[]).includes(backup)) {
    throw new Error(`AI_CLI_RESPALDO debe ser claude, gemini, opencode o antigravity (llegó "${backup}").`);
  }
  if (backup && backup === cli) throw new Error(`AI_CLI_RESPALDO debe ser distinto de AI_CLI (ambos son "${cli}").`);
  if (backup && cli === 'auto') {
    throw new Error('AI_CLI_RESPALDO solo aplica con un AI_CLI fijo; con AI_CLI=auto usa AI_CLI_ORDEN_BUSQUEDA / AI_CLI_ORDEN_MENSAJE.');
  }
  const orders = {
    busqueda: parseOrder(env.AI_CLI_ORDEN_BUSQUEDA, 'AI_CLI_ORDEN_BUSQUEDA', DEFAULT_ORDER.busqueda),
    mensaje: parseOrder(env.AI_CLI_ORDEN_MENSAJE, 'AI_CLI_ORDEN_MENSAJE', DEFAULT_ORDER.mensaje),
  };
  const antigravityModel = blank(env.AI_ANTIGRAVITY_MODEL) ?? 'flash';
  if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(antigravityModel)) {
    throw new Error('AI_ANTIGRAVITY_MODEL debe ser flash_lite, flash, pro o un id de modelo (letras, números, _ . : -).');
  }
  return {
    supabaseUrl,
    supabaseKey,
    cli: cli as CliSetting,
    orders,
    cliBackup: backup as BackupPreset | null,
    cliPath: blank(env.AI_CLI_PATH),
    command,
    argsMensaje: blank(env.AI_CLI_ARGS_MENSAJE),
    argsBusqueda: blank(env.AI_CLI_ARGS_BUSQUEDA),
    workerId: blank(env.WORKER_ID) ?? defaultWorkerId(),
    claudeConfigDir: blank(env.AI_CLAUDE_CONFIG_DIR) ?? defaultClaudeConfigDir(env),
    passAnthropicEnv: /^(1|true|si|sí|yes)$/i.test(blank(env.AI_PASS_ANTHROPIC_ENV) ?? ''),
    opencodeModel: blank(env.AI_OPENCODE_MODEL),
    geminiModel: blank(env.AI_GEMINI_MODEL),
    antigravityModel,
    opencodeUrl,
    opencodeUsername: blank(env.AI_OPENCODE_USERNAME) ?? 'opencode',
    opencodePassword: blank(env.AI_OPENCODE_PASSWORD),
    opencodeAppDir: blank(env.AI_OPENCODE_APP_DIR),
    envPass: (blank(env.AI_CLI_ENV_PASS) ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    systemMode: systemMode === 'stdin' ? 'stdin' : 'flag',
    timeouts: { mensaje: 120_000, busqueda: 300_000 },
  };
}

/**
 * Configuración con la que corre el respaldo: sus argumentos por defecto (sin AI_CLI_PATH ni AI_CLI_ARGS_*),
 * `--append-system-prompt` solo si es Claude Code. null si no hay respaldo.
 */
export function backupConfig(config: WorkerConfig): WorkerConfig | null {
  return config.cliBackup ? presetConfig(config, config.cliBackup) : null;
}

/** Configuración de un preajuste con sus argumentos por defecto (respaldo y modo automático). */
export function presetConfig(config: WorkerConfig, preset: CliPreset): WorkerConfig {
  return {
    ...config,
    cli: preset,
    cliBackup: null,
    cliPath: null,
    command: null,
    argsMensaje: null,
    argsBusqueda: null,
    systemMode: preset === 'claude' ? 'flag' : 'stdin',
  };
}

/** Motor que se informa en el latido: "claude" o, con respaldo activo, "claude+gemini". */
export function engineName(config: Pick<WorkerConfig, 'cli' | 'cliBackup'>, backupActive: boolean): string {
  return backupActive && config.cliBackup ? `${config.cli}+${config.cliBackup}` : config.cli;
}
