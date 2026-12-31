/**
 * Entorno mínimo para el CLI: solo lo que necesita para correr y usar su propio inicio de sesión.
 * Nunca pasa SUPABASE_* (ni aunque se pida). ANTHROPIC_* / CLAUDE_* solo con AI_PASS_ANTHROPIC_ENV=true.
 */
import { isOpencodeFamily, usesSystemClaudeProfile, WorkerConfig } from './config';

export const BASE_ENV_ALLOWLIST = [
  'PATH', 'PATHEXT', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'USER', 'LOGNAME',
  'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'TEMP', 'TMP', 'TMPDIR', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC',
  'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'SHELL', 'TERM',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR',
  // Proxy corporativo/doméstico, si lo hay.
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS',
] as const;

const ANTHROPIC_RE = /^(ANTHROPIC_|CLAUDE_)/i;
const FORBIDDEN_RE = /^SUPABASE_/i;
/** Credenciales/ajustes propios de Gemini CLI (solo para AI_CLI=gemini). */
const GEMINI_RE = /^(GEMINI_|GOOGLE_API_KEY$|GOOGLE_CLOUD_PROJECT$|GOOGLE_CLOUD_PROJECT_ID$|GOOGLE_CLOUD_LOCATION$|GOOGLE_GENAI_USE_VERTEXAI$|GOOGLE_APPLICATION_CREDENTIALS$)/i;

export function buildChildEnv(source: NodeJS.ProcessEnv, config: Pick<WorkerConfig, 'cli' | 'passAnthropicEnv' | 'envPass' | 'claudeConfigDir'>): NodeJS.ProcessEnv {
  const allow = new Set<string>([...BASE_ENV_ALLOWLIST, ...config.envPass.map((v) => v.toUpperCase())]);
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(source)) {
    if (v === undefined || FORBIDDEN_RE.test(k)) continue;
    const upper = k.toUpperCase();
    if (ANTHROPIC_RE.test(k)) {
      if (config.passAnthropicEnv) out[k] = v;
      continue;
    }
    if (upper.startsWith('OPENCODE_') && isOpencodeFamily(config.cli)) out[k] = v;
    else if (GEMINI_RE.test(k) && config.cli === 'gemini') out[k] = v;
    else if (allow.has(upper)) out[k] = v;
  }
  if (config.cli === 'claude') {
    // Aislamiento de cuenta: siempre la carpeta propia del colectivo, nunca la sesión por defecto del PC.
    for (const k of Object.keys(out)) if (k.toUpperCase() === 'CLAUDE_CONFIG_DIR') delete out[k];
    // Con "sistema" se usa la sesión por defecto de Claude Code tal cual: solo se lee, nunca se cierra ni se cambia.
    if (!usesSystemClaudeProfile(config.claudeConfigDir)) out.CLAUDE_CONFIG_DIR = config.claudeConfigDir;
  }
  return out;
}
