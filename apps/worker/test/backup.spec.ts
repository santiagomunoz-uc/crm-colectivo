import { backupConfig, engineName, loadConfig } from '../src/config';
import { executeJob, JobDeps } from '../src/job';
import { GEMINI_POLICY_FILE } from '../src/presets';
import { RunOptions, RunResult } from '../src/runner';

const base = { SUPABASE_URL: 'https://proyecto.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'clave-super-secreta', USERPROFILE: 'C:\\Users\\u' };
const cfg = (env: Record<string, string> = {}) => loadConfig({ ...base, AI_CLI: 'claude', AI_CLI_RESPALDO: 'gemini', ...env });

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, truncated: false, aborted: false, spawnError: null });
const res = (over: Partial<RunResult>): RunResult => ({ ...ok(''), ...over });
const job = { id: 'j1', kind: 'mensaje' as const, input: { system: 'S', user: 'U', meta: {} } };

/** El primer `run` es el principal (claude) y el segundo el respaldo (gemini). */
function deps(results: RunResult[], over: Partial<JobDeps> = {}) {
  const calls: RunOptions[] = [];
  const run = jest.fn(async (o: RunOptions) => (calls.push(o), results.shift() ?? ok('{}')));
  const d: JobDeps = {
    config: cfg(),
    sourceEnv: { PATH: 'p' },
    resolve: (c) => ({ file: `/bin/${c}`, prefixArgs: [], path: `/bin/${c}` }),
    resolveBackup: (c) => ({ file: `/respaldo/${c}`, prefixArgs: [], path: `/respaldo/${c}` }),
    run,
    ...over,
  };
  return { d, calls, run };
}

describe('configuración del respaldo', () => {
  it('AI_CLI_RESPALDO acepta claude, gemini, opencode o antigravity (sin distinguir mayúsculas)', () => {
    expect(cfg().cliBackup).toBe('gemini');
    expect(cfg({ AI_CLI_RESPALDO: ' Opencode ' }).cliBackup).toBe('opencode');
    expect(cfg({ AI_CLI_RESPALDO: '' }).cliBackup).toBeNull();
    expect(loadConfig({ ...base }).cliBackup).toBeNull();
  });

  it('rechaza preajustes que no son por trabajo y el mismo que AI_CLI', () => {
    for (const v of ['opencode-app', 'opencode-server', 'custom', 'cursor']) {
      expect(() => cfg({ AI_CLI_RESPALDO: v })).toThrow(/AI_CLI_RESPALDO debe ser claude, gemini, opencode o antigravity/);
    }
    expect(() => cfg({ AI_CLI_RESPALDO: 'claude' })).toThrow(/AI_CLI_RESPALDO debe ser distinto de AI_CLI/);
  });

  it('el respaldo usa sus argumentos por defecto: ignora AI_CLI_PATH / AI_CLI_ARGS_* y elige el modo del sistema', () => {
    const b = backupConfig(cfg({ AI_CLI_PATH: 'C:\\x\\claude.exe', AI_CLI_ARGS_MENSAJE: '--raro', AI_CLI_SYSTEM_MODE: 'flag' }))!;
    expect(b).toMatchObject({ cli: 'gemini', cliBackup: null, cliPath: null, argsMensaje: null, argsBusqueda: null, command: null, systemMode: 'stdin' });
    expect(backupConfig(cfg({ AI_CLI: 'gemini', AI_CLI_RESPALDO: 'claude' }))!.systemMode).toBe('flag');
    expect(backupConfig(loadConfig(base))).toBeNull();
  });

  it('nombre del motor en el latido', () => {
    expect(engineName(cfg(), true)).toBe('claude+gemini');
    expect(engineName(cfg(), false)).toBe('claude');
    expect(engineName(loadConfig({ ...base, AI_CLI: 'claude' }), true)).toBe('claude');
  });
});

describe('executeJob con respaldo', () => {
  it('principal OK → no se usa el respaldo', async () => {
    const { d, run } = deps([ok('{"subject":null,"body":"hola","missing":[]}')]);
    expect(await executeJob(job, d)).toEqual({ status: 'listo', result: { subject: null, body: 'hola', missing: [] }, engine: 'claude' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['código distinto de 0', res({ code: 1, stderr: 'sin sesión' })],
    ['tiempo agotado', res({ code: null, timedOut: true })],
    ['no encontrado', res({ code: null, spawnError: 'ENOENT' })],
    ['salida ilegible', ok('esto no es JSON')],
    ['salida truncada', res({ truncated: true })],
  ])('principal falla (%s) → reintenta una vez con el respaldo', async (_n, first) => {
    const { d, calls } = deps([first, ok('{"body":"desde gemini","missing":[]}')]);
    const out = await executeJob(job, d);
    expect(out).toEqual({ status: 'listo', result: { body: 'desde gemini', missing: [] }, engine: 'gemini' });
    expect(calls).toHaveLength(2);
    expect(calls[0].file).toBe('/bin/claude');
    // Respaldo: ejecutable propio, argumentos por defecto de gemini, política y settings en la carpeta temporal.
    expect(calls[1].file).toBe('/respaldo/gemini');
    expect(calls[1].args).toEqual(expect.arrayContaining(['--output-format', 'json', '--skip-trust', '--policy', GEMINI_POLICY_FILE]));
    expect(calls[1].args).not.toContain('--append-system-prompt');
    expect(Object.keys(calls[1].files ?? {})).toEqual(expect.arrayContaining(['.gemini/settings.json', GEMINI_POLICY_FILE]));
    expect(calls[1].stdin).toContain('<instrucciones_del_sistema>');
    // El entorno del respaldo es el de gemini: sin CLAUDE_CONFIG_DIR.
    expect(calls[0].env.CLAUDE_CONFIG_DIR).toBeDefined();
    expect(calls[1].env.CLAUDE_CONFIG_DIR).toBeUndefined();
  });

  it('el principal no se puede resolver → respaldo', async () => {
    const { d, run } = deps([ok('{"body":"b","missing":[]}')], { resolve: () => { throw new Error('No se encontró claude'); } });
    expect(await executeJob(job, d)).toMatchObject({ status: 'listo', engine: 'gemini' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('ambos fallan → un error corto que menciona los dos, sin secretos', async () => {
    const { d } = deps([res({ code: 2, stderr: 'clave-super-secreta rota' }), res({ code: null, timedOut: true })]);
    const out = await executeJob(job, d);
    expect(out.status).toBe('error');
    if (out.status !== 'error') return;
    expect(out.engine).toBe('gemini');
    expect(out.error).toMatch(/^claude: El CLI de IA terminó con error \(código 2\).* · gemini: El CLI de IA tardó más de 120 s$/);
    expect(out.error).not.toContain('clave-super-secreta');
    expect(out.error.length).toBeLessThanOrEqual(300);
  });

  it('abortado ("Worker detenido") → no se usa el respaldo', async () => {
    const { d, run } = deps([res({ code: null, aborted: true })]);
    expect(await executeJob(job, d)).toEqual({ status: 'error', error: 'Worker detenido', engine: 'claude' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('señal abortada durante el primer intento → no se usa el respaldo', async () => {
    const ctrl = new AbortController();
    const { d, run } = deps([], { signal: ctrl.signal });
    run.mockImplementationOnce(async () => (ctrl.abort(), res({ code: 1 })));
    expect((await executeJob(job, d)).status).toBe('error');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('sin resolveBackup (respaldo no encontrado al arrancar) → solo el principal', async () => {
    const { d, run } = deps([res({ code: 1, stderr: 'x' })], { resolveBackup: null });
    expect(await executeJob(job, d)).toMatchObject({ status: 'error', engine: 'claude' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('trabajo sin prompt → no se ejecuta nada', async () => {
    const { d, run } = deps([]);
    expect(await executeJob({ ...job, input: { system: 'S' } as any }, d)).toEqual({ status: 'error', error: 'Trabajo sin prompt', engine: 'claude' });
    expect(run).not.toHaveBeenCalled();
  });

  it('respaldo claude: --append-system-prompt y CLAUDE_CONFIG_DIR propio', async () => {
    const { d, calls } = deps([res({ code: 1 }), ok('{"body":"c","missing":[]}')], { config: cfg({ AI_CLI: 'gemini', AI_CLI_RESPALDO: 'claude' }) });
    expect(await executeJob(job, d)).toMatchObject({ status: 'listo', engine: 'claude' });
    expect(calls[1].args).toEqual(expect.arrayContaining(['-p', '--append-system-prompt', 'S']));
    expect(calls[1].stdin).toBe('U');
    expect(calls[1].env.CLAUDE_CONFIG_DIR).toMatch(/\.claude-colectivo$/);
  });
});
