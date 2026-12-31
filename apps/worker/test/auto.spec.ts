import { DEFAULT_ORDER, JOB_BUDGET_MS, loadConfig, parseOrder, presetConfig } from '../src/config';
import { applyPreference, attemptTimeout, chainFor, detectEngines, DetectDeps, Engine, enginesLabel, geminiUsable } from '../src/engines';
import { executeJob, JobDeps } from '../src/job';
import { RunOptions, RunResult } from '../src/runner';
import { Worker } from '../src/worker';

const base = { SUPABASE_URL: 'https://proyecto.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'clave-super-secreta', USERPROFILE: 'C:\\Users\\u' };
const auto = (env: Record<string, string> = {}) => loadConfig({ ...base, ...env });
const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, truncated: false, aborted: false, spawnError: null });
const fail = (over: Partial<RunResult> = {}): RunResult => ({ ...ok(''), code: 1, stderr: 'falló', ...over });
const cmd = (p: string) => ({ file: `/bin/${p}`, prefixArgs: [], path: `/bin/${p}` });

describe('configuración del modo automático', () => {
  it('AI_CLI vacío o "auto" → automático con el orden por defecto', () => {
    expect(auto()).toMatchObject({ cli: 'auto', orders: DEFAULT_ORDER });
    expect(auto({ AI_CLI: 'AUTO' }).cli).toBe('auto');
    expect(auto({ AI_CLI: 'claude' }).cli).toBe('claude');
  });

  it('AI_CLI_ORDEN_*: lista por comas, sin repetidos, solo motores conocidos', () => {
    expect(auto({ AI_CLI_ORDEN_BUSQUEDA: ' antigravity, Claude ,claude', AI_CLI_ORDEN_MENSAJE: 'opencode-app' }).orders).toEqual({
      busqueda: ['antigravity', 'claude'],
      mensaje: ['opencode-app'],
    });
    expect(() => auto({ AI_CLI_ORDEN_BUSQUEDA: 'claude,custom' })).toThrow(/AI_CLI_ORDEN_BUSQUEDA solo acepta .*"custom"/);
    expect(() => parseOrder(' , ', 'X', DEFAULT_ORDER.mensaje)).toThrow(/X está vacío/);
  });

  it('AI_CLI_RESPALDO solo con AI_CLI fijo', () => {
    expect(() => auto({ AI_CLI_RESPALDO: 'antigravity' })).toThrow(/AI_CLI_RESPALDO solo aplica con un AI_CLI fijo/);
    expect(auto({ AI_CLI: 'claude', AI_CLI_RESPALDO: 'antigravity' }).cliBackup).toBe('antigravity');
  });
});

describe('detección de motores (sin red)', () => {
  const deps = (found: string[], app = false): DetectDeps & { appClients: number } => {
    const d = {
      appClients: 0,
      resolveCli: (p: string) => {
        if (!found.includes(p)) throw new Error('no');
        return cmd(p);
      },
      detectOpencodeApp: () => {
        if (!app) throw new Error('no');
        return 'C:\\OpenCode.exe';
      },
      opencodeAppClient: () => {
        d.appClients++;
        return async () => ({}) as any;
      },
    };
    return d;
  };

  it('detecta en orden, explica los que no usa y no arranca la app de OpenCode', () => {
    const d = deps(['claude', 'antigravity', 'gemini'], true);
    const { engines, skipped } = detectEngines(auto(), {}, d);
    expect(engines.map((e) => e.preset)).toEqual(['claude', 'opencode-app', 'antigravity']);
    expect(engines[1].target).toBe('C:\\OpenCode.exe');
    expect(d.appClients).toBe(1); // solo se crea el cliente perezoso; el servidor arranca al primer trabajo
    expect(skipped).toEqual([
      'opencode: el CLI no está en el PATH',
      'gemini: sin GEMINI_API_KEY ni GOOGLE_CLOUD_PROJECT (la cuenta personal ya no sirve)',
    ]);
    // Cada motor corre con su preajuste y argumentos por defecto.
    expect(engines[0].config).toMatchObject({ cli: 'claude', systemMode: 'flag', cliPath: null });
    expect(engines[2].config).toMatchObject({ cli: 'antigravity', systemMode: 'stdin' });
  });

  it('gemini solo con clave de API o proyecto de Google Cloud', () => {
    expect(geminiUsable({})).toBe(false);
    expect(geminiUsable({ GEMINI_API_KEY: ' ' })).toBe(false);
    for (const k of ['GEMINI_API_KEY', 'GOOGLE_CLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT_ID']) expect(geminiUsable({ [k]: 'x' })).toBe(true);
    const { engines } = detectEngines(auto(), { GOOGLE_CLOUD_PROJECT: 'p' }, deps(['gemini']));
    expect(engines.map((e) => e.preset)).toEqual(['gemini']);
  });

  it('solo busca los motores que aparecen en algún orden', () => {
    const d = deps(['claude', 'antigravity']);
    const { engines, skipped } = detectEngines(auto({ AI_CLI_ORDEN_BUSQUEDA: 'antigravity', AI_CLI_ORDEN_MENSAJE: 'antigravity' }), {}, d);
    expect(engines.map((e) => e.preset)).toEqual(['antigravity']);
    expect(skipped).toEqual([]);
  });

  it('orden por tipo: "opencode" toma el CLI y si no la app; etiqueta del latido', () => {
    const e = (preset: any): Engine => ({ preset, config: presetConfig(auto(), preset), resolve: () => cmd(preset), target: preset });
    const all = [e('claude'), e('opencode-app'), e('antigravity')];
    expect(chainFor(all, DEFAULT_ORDER.busqueda).map((x) => x.preset)).toEqual(['claude', 'opencode-app', 'antigravity']);
    expect(chainFor([...all, e('opencode')], ['opencode', 'opencode-app']).map((x) => x.preset)).toEqual(['opencode', 'opencode-app']);
    expect(chainFor(all, ['antigravity', 'claude']).map((x) => x.preset)).toEqual(['antigravity', 'claude']);
    expect(enginesLabel([chainFor(all, ['claude', 'opencode']), chainFor(all, ['antigravity', 'claude'])])).toBe('claude+opencode-app+antigravity');
  });

  it('tiempo por intento: el de su tipo sin pasar lo que queda; Antigravity en búsqueda usa todo lo que queda', () => {
    const c = presetConfig(auto(), 'claude');
    expect(attemptTimeout({ preset: 'claude', config: c }, 'busqueda', 420_000)).toBe(300_000);
    expect(attemptTimeout({ preset: 'claude', config: c }, 'mensaje', 50_000)).toBe(50_000);
    expect(attemptTimeout({ preset: 'antigravity', config: c }, 'busqueda', 420_000)).toBe(420_000);
    expect(attemptTimeout({ preset: 'antigravity', config: c }, 'mensaje', 180_000)).toBe(120_000);
    expect(JOB_BUDGET_MS).toEqual({ mensaje: 180_000, busqueda: 420_000 });
  });
});

describe('executeJob en modo automático', () => {
  const job = (kind: 'mensaje' | 'busqueda' = 'busqueda') => ({ id: 'j1', kind, input: { system: 'S', user: 'U', meta: {} } });
  const engine = (preset: 'claude' | 'opencode' | 'gemini'): Engine => ({
    preset, config: presetConfig(auto(), preset), resolve: () => cmd(preset), target: preset,
  });

  function setup(results: (RunResult | ((o: RunOptions) => RunResult))[], chain: Engine[], over: Partial<JobDeps> = {}) {
    const calls: RunOptions[] = [];
    let clock = 0;
    const run = jest.fn(async (o: RunOptions) => {
      calls.push(o);
      const r = results.shift() ?? ok('{}');
      return typeof r === 'function' ? r(o) : r;
    });
    const d: JobDeps = {
      config: auto(), sourceEnv: {}, resolve: () => { throw new Error('no'); }, run,
      chain: () => chain, now: () => clock, ...over,
    };
    return { d, calls, run, tick: (ms: number) => (clock += ms) };
  }

  it('prueba en orden y pasa al siguiente si falla', async () => {
    const { d, calls } = setup([fail(), fail({ code: null, timedOut: true }), ok('{"candidates":[]}')], [engine('claude'), engine('opencode'), engine('gemini')]);
    expect(await executeJob(job(), d)).toEqual({ status: 'listo', result: { candidates: [] }, engine: 'gemini' });
    expect(calls.map((c) => c.file)).toEqual(['/bin/claude', '/bin/opencode', '/bin/gemini']);
  });

  it('el primero que responde gana', async () => {
    const { d, run } = setup([ok('{"ok":1}')], [engine('claude'), engine('gemini')]);
    expect(await executeJob(job('mensaje'), d)).toMatchObject({ status: 'listo', engine: 'claude' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('presupuesto total: cada intento recibe lo que queda y no se empieza otro sin tiempo', async () => {
    const h = setup([], [engine('claude'), engine('opencode'), engine('gemini')]);
    h.run.mockImplementationOnce(async (o: RunOptions) => (h.calls.push(o), h.tick(170_000), fail()));
    h.run.mockImplementationOnce(async (o: RunOptions) => (h.calls.push(o), h.tick(7_000), fail()));
    const out = await executeJob(job('mensaje'), h.d);
    expect(h.calls.map((c) => c.timeoutMs)).toEqual([120_000, 10_000]); // 180 s en total; gemini no alcanza a empezar (< 5 s)
    expect(out).toMatchObject({ status: 'error', engine: 'opencode' });
  });

  it('Antigravity en búsqueda usa todo el tiempo que le queda', async () => {
    const seen: number[] = [];
    const ag: Engine = { ...engine('claude'), preset: 'antigravity', config: presetConfig(auto(), 'antigravity') };
    const h = setup([], [engine('claude'), ag], {
      antigravityFindHub: () => { throw new Error('Abre Antigravity en este PC'); },
    });
    h.run.mockImplementationOnce(async (o: RunOptions) => (seen.push(o.timeoutMs), h.tick(100_000), fail()));
    const out = await executeJob(job('busqueda'), h.d);
    expect(seen).toEqual([300_000]);
    // App cerrada: se salta con su motivo y se resume con el anterior.
    expect(out.status).toBe('error');
    if (out.status === 'error') expect(out.error).toMatch(/^claude: .* · antigravity: Abre Antigravity en este PC/);
  });

  it('nunca sigue después de un aborto ("Worker detenido")', async () => {
    const ctrl = new AbortController();
    const { d, run } = setup([], [engine('claude'), engine('gemini')], { signal: ctrl.signal });
    run.mockImplementationOnce(async () => (ctrl.abort(), { ...ok(''), aborted: true }));
    expect(await executeJob(job(), d)).toEqual({ status: 'error', error: 'Worker detenido', engine: 'claude' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('varios errores se resumen en 300 caracteres como máximo, sin secretos', async () => {
    const long = fail({ stderr: `clave-super-secreta ${'x'.repeat(400)}` });
    const { d } = setup([long, long, long], [engine('claude'), engine('opencode'), engine('gemini')]);
    const out = await executeJob(job(), d);
    expect(out.status).toBe('error');
    if (out.status !== 'error') return;
    expect(out.error.length).toBeLessThanOrEqual(300);
    expect(out.error).toMatch(/^claude: .* · opencode: .* · gemini: /);
    expect(out.error).not.toContain('clave-super-secreta');
  });

  it('sin motores detectados → error claro', async () => {
    const { d } = setup([], []);
    expect(await executeJob(job(), d)).toEqual({ status: 'error', error: 'No hay ningún motor de IA disponible en este PC', engine: 'auto' });
  });

  it('el latido informa los motores detectados', async () => {
    const calls: any[] = [];
    const db = { from: () => ({ upsert: (p: any) => (calls.push(p), Promise.resolve({ error: null })) }), rpc: async () => ({ data: [], error: null }) };
    const w = new Worker({ db, config: auto(), sourceEnv: {}, resolve: () => cmd('x'), version: '1', engineLabel: 'claude+opencode-app+antigravity', log: { info: () => undefined, error: () => undefined } });
    await w.heartbeat();
    expect(calls[0].engine).toBe('claude+opencode-app+antigravity');
  });
});

describe('preferencia del usuario (meta.engine)', () => {
  const e = (preset: any): Engine => ({ preset, config: presetConfig(auto(), preset), resolve: () => cmd(preset), target: preset });
  const claude = e('claude');
  const app = e('opencode-app');
  const ag = e('antigravity');
  const detected = [claude, app, ag];
  const jobWith = (engine: unknown) => ({ id: 'j9', kind: 'busqueda' as const, input: { system: 'S', user: 'U', meta: { engine } } });

  it('applyPreference: el elegido va primero y el resto sigue el orden sin repetirlo', () => {
    expect(applyPreference([claude, app, ag], detected, 'antigravity')).toEqual({ chain: [ag, claude, app], note: 'preferencia del usuario: antigravity' });
    // "opencode" usa la app si no hay CLI; también si no estaba en el orden de ese tipo.
    expect(applyPreference([claude], detected, 'opencode').chain).toEqual([app, claude]);
  });

  it('applyPreference: no detectado → orden normal con aviso; valor desconocido o vacío → sin cambios ni aviso', () => {
    const r = applyPreference([claude, ag], detected, 'gemini');
    expect(r.chain).toEqual([claude, ag]);
    expect(r.note).toMatch(/gemini \(no está disponible en este PC/);
    for (const v of [undefined, null, 'auto', 'rm -rf', 3]) expect(applyPreference([claude, ag], detected, v)).toEqual({ chain: [claude, ag], note: null });
  });

  it('executeJob en automático prueba primero el preferido y lo registra en el log', async () => {
    const files: string[] = [];
    const info = jest.fn();
    const run = jest.fn(async (o: RunOptions) => (files.push(o.file), ok('{"candidates":[]}')));
    const d: JobDeps = { config: auto(), sourceEnv: {}, resolve: () => cmd('x'), run, chain: () => [e('gemini'), claude], detected, log: { info }, now: () => 0 };
    await executeJob(jobWith('claude'), d);
    expect(files).toEqual(['/bin/claude']);
    expect(info).toHaveBeenCalledWith('Trabajo j9 (busqueda): preferencia del usuario: claude');
  });

  it('con un AI_CLI fijo se ignora meta.engine', async () => {
    const files: string[] = [];
    const info = jest.fn();
    const run = jest.fn(async (o: RunOptions) => (files.push(o.file), ok('{"candidates":[]}')));
    const fixed = loadConfig({ ...base, AI_CLI: 'claude' });
    const d: JobDeps = { config: fixed, sourceEnv: {}, resolve: () => cmd('claude'), run, chain: () => [claude], detected: [claude, e('gemini')], log: { info } };
    await executeJob(jobWith('gemini'), d);
    expect(files).toEqual(['/bin/claude']);
    expect(info).not.toHaveBeenCalled();
  });
});
