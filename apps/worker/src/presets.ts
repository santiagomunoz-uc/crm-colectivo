/** Argumentos de cada preajuste y forma de entregar el prompt. */
import { splitArgs } from './argv';
import { JobKind, WorkerConfig } from './config';

export interface Invocation {
  /** Nombre del comando (se resuelve con resolveCli). */
  command: string;
  args: string[];
  stdin: string;
  /** Archivos a escribir en la carpeta temporal antes de ejecutar. */
  files: Record<string, string>;
}

/** Herramientas de Claude Code que nunca se permiten (archivos, shell, subagentes, notebooks). */
export const CLAUDE_ALWAYS_DENY = [
  'Bash', 'BashOutput', 'KillShell', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Read', 'Glob', 'Grep', 'LS',
  'Task', 'TodoWrite', 'SlashCommand', 'Skill',
];
export const CLAUDE_WEB_TOOLS = ['WebSearch', 'WebFetch'];
export const CLAUDE_MAX_TURNS: Record<JobKind, number> = { mensaje: 3, busqueda: 12 };

/** Prompt de sistema antepuesto al de usuario (para CLIs sin opción de sistema). */
export function joinPrompt(system: string, user: string): string {
  return `<instrucciones_del_sistema>\n${system}\n</instrucciones_del_sistema>\n\n${user}\n`;
}

export function claudeArgs(kind: JobKind): string[] {
  const deny = kind === 'mensaje' ? [...CLAUDE_ALWAYS_DENY, ...CLAUDE_WEB_TOOLS] : CLAUDE_ALWAYS_DENY;
  const args = ['-p', '--output-format', 'json', '--max-turns', String(CLAUDE_MAX_TURNS[kind])];
  // Sin servidores MCP: solo los de --mcp-config, y no se pasa ninguno.
  args.push('--strict-mcp-config');
  if (kind === 'busqueda') args.push('--allowedTools', CLAUDE_WEB_TOOLS.join(','));
  args.push('--disallowedTools', deny.join(','));
  return args;
}

/** Herramientas de Gemini CLI. Ninguna de archivos, shell ni memoria; en búsqueda solo las web. */
export const GEMINI_ALWAYS_EXCLUDE = [
  'run_shell_command', 'write_file', 'replace', 'read_file', 'read_many_files', 'list_directory', 'glob',
  'search_file_content', 'save_memory', 'write_todos',
];
export const GEMINI_WEB_TOOLS = ['google_web_search', 'web_fetch'];

export function geminiArgs(kind: JobKind, model: string | null): string[] {
  // Sin -p: con stdin redirigido Gemini CLI corre sin interfaz y lee el prompt de stdin.
  const args = ['--output-format', 'json', '--approval-mode', 'default'];
  if (kind === 'busqueda') args.push('--allowed-tools', GEMINI_WEB_TOOLS.join(','));
  if (model) args.push('-m', model);
  return args;
}

/** Ajustes de la carpeta de trabajo (`.gemini/settings.json`): excluye herramientas y servidores MCP. */
export function geminiWorkspaceSettings(kind: JobKind): string {
  const exclude = kind === 'mensaje' ? [...GEMINI_ALWAYS_EXCLUDE, ...GEMINI_WEB_TOOLS] : GEMINI_ALWAYS_EXCLUDE;
  return JSON.stringify(
    {
      // Formato actual y el anterior, por compatibilidad entre versiones.
      tools: { exclude, ...(kind === 'busqueda' ? { core: GEMINI_WEB_TOOLS } : {}) },
      excludeTools: exclude,
      ...(kind === 'busqueda' ? { coreTools: GEMINI_WEB_TOOLS } : {}),
      mcpServers: {},
    },
    null,
    2,
  );
}

/** opencode lee `opencode.json` de la carpeta del proyecto: se usa para negar shell y edición. */
export function opencodeProjectConfig(kind: JobKind): string {
  return JSON.stringify(
    {
      $schema: 'https://opencode.ai/config.json',
      permission: { edit: 'deny', bash: 'deny', webfetch: kind === 'busqueda' ? 'allow' : 'deny' },
      mcp: {},
    },
    null,
    2,
  );
}

/** Reemplaza `{system}` en los argumentos dados por el usuario. Devuelve si lo usó. */
function substitute(args: string[], system: string): { args: string[]; used: boolean } {
  let used = false;
  const out = args.map((a) => (a.includes('{system}') ? ((used = true), a.split('{system}').join(system)) : a));
  return { args: out, used };
}

export function buildInvocation(config: WorkerConfig, kind: JobKind, system: string, user: string): Invocation {
  const override = kind === 'mensaje' ? config.argsMensaje : config.argsBusqueda;
  const files: Record<string, string> = {};
  let command: string;
  let args: string[];

  if (config.cli === 'claude') {
    command = 'claude';
    args = override ? splitArgs(override) : claudeArgs(kind);
  } else if (config.cli === 'gemini') {
    command = 'gemini';
    args = override ? splitArgs(override) : geminiArgs(kind, config.geminiModel);
    files['.gemini/settings.json'] = geminiWorkspaceSettings(kind);
  } else if (config.cli === 'opencode') {
    command = 'opencode';
    args = override ? splitArgs(override) : ['run', ...(config.opencodeModel ? ['-m', config.opencodeModel] : [])];
    files['opencode.json'] = opencodeProjectConfig(kind);
  } else {
    const parts = splitArgs(config.command ?? '');
    command = parts[0];
    args = [...parts.slice(1), ...(override ? splitArgs(override) : [])];
  }

  const sub = substitute(args, system);
  args = sub.args;
  if (sub.used) return { command, args, stdin: user, files };
  if (config.cli === 'claude' && config.systemMode === 'flag') {
    return { command, args: [...args, '--append-system-prompt', system], stdin: user, files };
  }
  return { command, args, stdin: joinPrompt(system, user), files };
}
