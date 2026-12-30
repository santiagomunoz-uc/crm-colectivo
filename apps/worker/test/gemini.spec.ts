import { buildChildEnv } from '../src/child-env';
import { loadConfig } from '../src/config';
import { parseCliOutput } from '../src/extract';
import { buildInvocation, GEMINI_ALWAYS_EXCLUDE, GEMINI_POLICY_FILE, GEMINI_WEB_TOOLS, joinPrompt } from '../src/presets';

const base = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', USERPROFILE: 'C:\\Users\\u', AI_CLI: 'gemini' };
const cfg = (env: Record<string, string> = {}) => loadConfig({ ...base, ...env });

describe('preajuste gemini', () => {
  it('mensaje: JSON, sin herramientas, prompt por stdin', () => {
    const inv = buildInvocation(cfg(), 'mensaje', 'SYS', 'USR');
    expect(inv.command).toBe('gemini');
    expect(inv.args).toEqual([
      '--output-format', 'json', '--approval-mode', 'default', '--skip-trust', '--extensions', 'none',
      '--policy', GEMINI_POLICY_FILE, '--admin-policy', GEMINI_POLICY_FILE,
    ]);
    expect(inv.args).not.toContain('--yolo');
    expect(inv.stdin).toBe(joinPrompt('SYS', 'USR'));
    const s = JSON.parse(inv.files['.gemini/settings.json']);
    expect(s.tools.exclude).toEqual(expect.arrayContaining([...GEMINI_ALWAYS_EXCLUDE, ...GEMINI_WEB_TOOLS]));
    expect(s.mcpServers).toEqual({});
    // La política va por bandera (no depende de la confianza de la carpeta): niega todo y no tiene reglas allow.
    const policy = inv.files[GEMINI_POLICY_FILE];
    expect(policy).toContain('[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 900');
    expect(policy).toContain('toolName = "*"\nmcpName = "*"\ndecision = "deny"');
    expect(policy).not.toContain('allow');
  });

  it('búsqueda: solo herramientas web y modelo opcional', () => {
    const inv = buildInvocation(cfg({ AI_GEMINI_MODEL: 'gemini-2.5-flash' }), 'busqueda', 'S', 'U');
    expect(inv.args[inv.args.indexOf('--allowed-tools') + 1]).toBe('google_web_search,web_fetch');
    expect(inv.args.slice(-2)).toEqual(['-m', 'gemini-2.5-flash']);
    const s = JSON.parse(inv.files['.gemini/settings.json']);
    expect(s.tools.core).toEqual(GEMINI_WEB_TOOLS);
    expect(s.tools.exclude).not.toContain('web_fetch');
    expect(s.tools.exclude).toContain('run_shell_command');
    // En búsqueda la política permite solo las herramientas web (prioridad mayor que el deny general).
    expect(inv.files[GEMINI_POLICY_FILE]).toContain('toolName = ["google_web_search", "web_fetch"]\ndecision = "allow"\npriority = 950');
    expect(inv.args).toEqual(expect.arrayContaining(['--skip-trust', '--policy', '--admin-policy']));
  });

  it('AI_CLI_ARGS_* reemplaza los argumentos', () => {
    const inv = buildInvocation(cfg({ AI_CLI_ARGS_MENSAJE: '-p "hola" --output-format text' }), 'mensaje', 'S', 'U');
    expect(inv.args).toEqual(['-p', 'hola', '--output-format', 'text']);
  });

  it('entorno: pasa GEMINI_* solo a gemini y nunca SUPABASE_*', () => {
    const src = { PATH: 'p', GEMINI_API_KEY: 'g', GOOGLE_CLOUD_PROJECT: 'proj', SUPABASE_SERVICE_ROLE_KEY: 's', ANTHROPIC_API_KEY: 'a' };
    const env = buildChildEnv(src, cfg());
    expect(env.GEMINI_API_KEY).toBe('g');
    expect(env.GOOGLE_CLOUD_PROJECT).toBe('proj');
    expect(env.SUPABASE_SERVICE_ROLE_KEY).toBeUndefined();
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(buildChildEnv(src, cfg({ AI_CLI: 'claude' })).GEMINI_API_KEY).toBeUndefined();
  });
});

describe('salida de gemini', () => {
  it('toma el JSON dentro de response', () => {
    const out = JSON.stringify({ response: 'Listo:\n```json\n{"ok":true}\n```', stats: { models: {} } });
    expect(parseCliOutput(out)).toEqual({ ok: true, value: { ok: true } });
  });
  it('error de gemini → mensaje corto', () => {
    const out = JSON.stringify({ error: { type: 'FatalAuthenticationError', message: 'x' }, stats: {} });
    const r = parseCliOutput(out);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/FatalAuthenticationError/);
  });
});
