import { splitArgs } from '../src/argv';
import { loadConfig } from '../src/config';
import { buildInvocation, CLAUDE_ALWAYS_DENY, joinPrompt } from '../src/presets';

const base = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', USERPROFILE: 'C:\\Users\\u' };
const cfg = (env: Record<string, string> = {}) => loadConfig({ ...base, AI_CLI: 'claude', ...env });
const argAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

describe('argumentos por preajuste', () => {
  it('claude · mensaje: -p json, sin herramientas web ni de archivos, sistema por --append-system-prompt', () => {
    const inv = buildInvocation(cfg(), 'mensaje', 'SISTEMA', 'USUARIO');
    expect(inv.command).toBe('claude');
    expect(inv.args.slice(0, 3)).toEqual(['-p', '--output-format', 'json']);
    expect(argAfter(inv.args, '--max-turns')).toBe('3');
    expect(inv.args).toContain('--strict-mcp-config');
    expect(inv.args).not.toContain('--allowedTools');
    const deny = argAfter(inv.args, '--disallowedTools').split(',');
    expect(deny).toEqual(expect.arrayContaining(['Bash', 'Edit', 'Write', 'NotebookEdit', 'WebSearch', 'WebFetch', 'Read']));
    expect(argAfter(inv.args, '--append-system-prompt')).toBe('SISTEMA');
    expect(inv.stdin).toBe('USUARIO');
    expect(inv.files).toEqual({});
  });

  it('claude · búsqueda: solo WebSearch y WebFetch permitidas', () => {
    const inv = buildInvocation(cfg(), 'busqueda', 'S', 'U');
    expect(argAfter(inv.args, '--allowedTools')).toBe('WebSearch,WebFetch');
    const deny = argAfter(inv.args, '--disallowedTools').split(',');
    expect(deny).toEqual(CLAUDE_ALWAYS_DENY);
    expect(deny).not.toContain('WebSearch');
    expect(argAfter(inv.args, '--max-turns')).toBe('12');
  });

  it('claude con AI_CLI_SYSTEM_MODE=stdin: sistema antepuesto', () => {
    const inv = buildInvocation(cfg({ AI_CLI_SYSTEM_MODE: 'stdin' }), 'mensaje', 'S', 'U');
    expect(inv.args).not.toContain('--append-system-prompt');
    expect(inv.stdin).toBe(joinPrompt('S', 'U'));
  });

  it('AI_CLI_ARGS_* reemplaza los argumentos y {system} se sustituye', () => {
    const inv = buildInvocation(cfg({ AI_CLI_ARGS_BUSQUEDA: '-p --system-prompt "{system}" --max-turns 20' }), 'busqueda', 'S S', 'U');
    expect(inv.args).toEqual(['-p', '--system-prompt', 'S S', '--max-turns', '20']);
    expect(inv.stdin).toBe('U');
  });

  it('opencode: run (+ -m), prompt con sistema por stdin y opencode.json que niega shell y edición', () => {
    const inv = buildInvocation(cfg({ AI_CLI: 'opencode', AI_OPENCODE_MODEL: 'anthropic/claude-sonnet-4' }), 'mensaje', 'S', 'U');
    expect(inv.command).toBe('opencode');
    expect(inv.args).toEqual(['run', '-m', 'anthropic/claude-sonnet-4']);
    expect(inv.stdin).toBe(joinPrompt('S', 'U'));
    const conf = JSON.parse(inv.files['opencode.json']);
    expect(conf.permission).toEqual({ edit: 'deny', bash: 'deny', webfetch: 'deny' });
    expect(JSON.parse(buildInvocation(cfg({ AI_CLI: 'opencode' }), 'busqueda', 'S', 'U').files['opencode.json']).permission.webfetch).toBe('allow');
    expect(buildInvocation(cfg({ AI_CLI: 'opencode' }), 'busqueda', 'S', 'U').args).toEqual(['run']);
  });

  it('custom: AI_CLI_COMMAND partido sin shell + argumentos extra', () => {
    const inv = buildInvocation(
      cfg({ AI_CLI: 'custom', AI_CLI_COMMAND: '"C:\\Program Files\\ia\\ia.exe" --json', AI_CLI_ARGS_MENSAJE: "--modo 'corto y claro'" }),
      'mensaje', 'S', 'U',
    );
    expect(inv.command).toBe('C:\\Program Files\\ia\\ia.exe');
    expect(inv.args).toEqual(['--json', '--modo', 'corto y claro']);
    expect(inv.stdin).toBe(joinPrompt('S', 'U'));
  });
});

describe('splitArgs', () => {
  it.each([
    ['a b  c', ['a', 'b', 'c']],
    ['"a b" \'c d\' e', ['a b', 'c d', 'e']],
    ['--x="1 2" ""', ['--x=1 2', '']],
    ['"con \\"comillas\\""', ['con "comillas"']],
    ['; rm -rf / && echo', [';', 'rm', '-rf', '/', '&&', 'echo']],
  ])('%p', (input, expected) => expect(splitArgs(input)).toEqual(expected));

  it('comillas sin cerrar → error', () => expect(() => splitArgs('"abc')).toThrow('Comillas sin cerrar'));
});

describe('configuración', () => {
  it('valores por defecto y errores', () => {
    const c = cfg();
    expect(c).toMatchObject({ cli: 'claude', cliPath: null, passAnthropicEnv: false, timeouts: { mensaje: 120_000, busqueda: 300_000 } });
    expect(c.claudeConfigDir).toMatch(/\.claude-colectivo$/);
    expect(c.workerId).toMatch(/^pc-/);
    expect(cfg({ AI_CLAUDE_CONFIG_DIR: 'D:\\otra', WORKER_ID: 'pc-sm', AI_PASS_ANTHROPIC_ENV: 'true' })).toMatchObject({
      claudeConfigDir: 'D:\\otra', workerId: 'pc-sm', passAnthropicEnv: true,
    });
    expect(() => loadConfig({})).toThrow('SUPABASE_URL');
    // Sin AI_CLI el modo es automático, con el orden por defecto.
    expect(loadConfig({ ...base })).toMatchObject({ cli: 'auto', orders: { busqueda: ['claude', 'opencode', 'gemini', 'antigravity'] } });
    expect(() => cfg({ AI_CLI: 'gpt' })).toThrow('AI_CLI');
    expect(() => cfg({ AI_CLI: 'custom' })).toThrow('AI_CLI_COMMAND');
    expect(() => cfg({ AI_CLI: 'opencode-server' })).toThrow('AI_OPENCODE_URL');
    expect(cfg({ AI_CLI: 'opencode-server', AI_OPENCODE_URL: 'http://127.0.0.1:4096', AI_OPENCODE_PASSWORD: 'p' })).toMatchObject({
      cli: 'opencode-server', opencodeUrl: 'http://127.0.0.1:4096', opencodeUsername: 'opencode', opencodePassword: 'p',
    });
    expect(cfg({ AI_CLI: 'OpenCode-App', AI_OPENCODE_APP_DIR: 'D:\\oc' })).toMatchObject({ cli: 'opencode-app', opencodeAppDir: 'D:\\oc' });
  });
});
