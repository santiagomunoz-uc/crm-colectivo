import { hostname, homedir } from 'node:os';
import { join } from 'node:path';

export const CLI_PRESETS = ['claude', 'gemini', 'opencode', 'opencode-app', 'opencode-server', 'custom'] as const;
/** Preajustes que hablan con un servidor de OpenCode por HTTP (no ejecutan un CLI por trabajo). */
export const HTTP_PRESETS = ['opencode-app', 'opencode-server'] as const;
export const isHttpPreset = (p: string): p is (typeof HTTP_PRESETS)[number] => (HTTP_PRESETS as readonly string[]).includes(p);
export const isOpencodeFamily = (p: string) => p === 'opencode' || isHttpPreset(p);
export type CliPreset = (typeof CLI_PRESETS)[number];
export type JobKind = 'mensaje' | 'busqueda';

export interface WorkerConfig {
  supabaseUrl: string;
  supabaseKey: string;
  cli: CliPreset;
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
  const cli = (blank(env.AI_CLI) ?? 'claude').toLowerCase();
  if (!(CLI_PRESETS as readonly string[]).includes(cli)) {
    throw new Error(`AI_CLI debe ser claude, gemini, opencode, opencode-app, opencode-server o custom (llegó "${cli}").`);
  }
  const opencodeUrl = blank(env.AI_OPENCODE_URL);
  if (cli === 'opencode-server' && !opencodeUrl) throw new Error('Con AI_CLI=opencode-server hay que definir AI_OPENCODE_URL (p. ej. http://127.0.0.1:4096).');
  const command = blank(env.AI_CLI_COMMAND);
  if (cli === 'custom' && !command) throw new Error('Con AI_CLI=custom hay que definir AI_CLI_COMMAND.');
  const systemMode = (blank(env.AI_CLI_SYSTEM_MODE) ?? (cli === 'claude' ? 'flag' : 'stdin')).toLowerCase();
  return {
    supabaseUrl,
    supabaseKey,
    cli: cli as CliPreset,
    cliPath: blank(env.AI_CLI_PATH),
    command,
    argsMensaje: blank(env.AI_CLI_ARGS_MENSAJE),
    argsBusqueda: blank(env.AI_CLI_ARGS_BUSQUEDA),
    workerId: blank(env.WORKER_ID) ?? defaultWorkerId(),
    claudeConfigDir: blank(env.AI_CLAUDE_CONFIG_DIR) ?? defaultClaudeConfigDir(env),
    passAnthropicEnv: /^(1|true|si|sí|yes)$/i.test(blank(env.AI_PASS_ANTHROPIC_ENV) ?? ''),
    opencodeModel: blank(env.AI_OPENCODE_MODEL),
    geminiModel: blank(env.AI_GEMINI_MODEL),
    opencodeUrl,
    opencodeUsername: blank(env.AI_OPENCODE_USERNAME) ?? 'opencode',
    opencodePassword: blank(env.AI_OPENCODE_PASSWORD),
    opencodeAppDir: blank(env.AI_OPENCODE_APP_DIR),
    envPass: (blank(env.AI_CLI_ENV_PASS) ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    systemMode: systemMode === 'stdin' ? 'stdin' : 'flag',
    timeouts: { mensaje: 120_000, busqueda: 300_000 },
  };
}
