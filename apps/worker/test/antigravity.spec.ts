import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ANTIGRAVITY_MAX_PROMPT, antigravityPrompt, conversationState, decodeProto, findLiveHub, NOT_OPEN, parseNewConversation,
  plannerText, readSteps, runAntigravity, STEP_STATUS, STEP_TYPE, StepRow,
} from '../src/antigravity';
import { loadConfig } from '../src/config';
import { executeJob } from '../src/job';
import { resolveCli } from '../src/resolve';
import { RunOptions, RunResult } from '../src/runner';

// ── Codificador protobuf mínimo para fabricar pasos sintéticos (nunca se usan .db reales) ──
const varint = (n: number): number[] => {
  const out: number[] = [];
  let v = n;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
};
const vField = (f: number, n: number) => Buffer.from([...varint((f << 3) | 0), ...varint(n)]);
const bField = (f: number, b: Buffer | string) => {
  const data = typeof b === 'string' ? Buffer.from(b, 'utf8') : b;
  return Buffer.concat([Buffer.from([...varint((f << 3) | 2), ...varint(data.length)]), data]);
};
/** CortexStep con PlannerResponse { response=1, modified_response=8 } en el campo 20. */
const plannerStep = (response: string, modified = '') =>
  Buffer.concat([vField(1, STEP_TYPE.PLANNER_RESPONSE), vField(4, STEP_STATUS.DONE), bField(5, Buffer.concat([vField(3, 2)])), bField(20, Buffer.concat([bField(1, response), ...(modified ? [bField(8, modified)] : []), vField(12, 2)]))]);
const userStep = (text: string) => Buffer.concat([vField(1, STEP_TYPE.USER_INPUT), vField(4, STEP_STATUS.DONE), bField(19, bField(2, text))]);
const step = (idx: number, step_type: number, status: number, payload: Buffer | null): StepRow => ({ idx, step_type, status, step_payload: payload });

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: '', timedOut: false, truncated: false, aborted: false, spawnError: null });
const CONV = '11111111-2222-4333-8444-555555555555';
const newConv = JSON.stringify({ response: { newConversation: { prompt: 'x', conversationId: CONV } } });
const HUB = { pid: 1, httpPort: 5555, csrfToken: 'token-csrf-secreto-123' };

describe('protobuf y pasos de Antigravity', () => {
  it('decodifica varints, cadenas y mensajes anidados', () => {
    const f = decodeProto(Buffer.concat([vField(1, 300), bField(2, 'hola')]));
    expect(f[0]).toEqual({ field: 1, wire: 0, value: 300n });
    expect(f[1].field).toBe(2);
    expect(Buffer.from((f[1] as any).bytes).toString()).toBe('hola');
    expect(() => decodeProto(Buffer.from([0x0a, 0x05, 0x61]))).toThrow(/truncado/);
  });

  it('texto de la respuesta: modified_response si existe, si no response (UTF-8)', () => {
    expect(plannerText(plannerStep('{"ok":true}'))).toBe('{"ok":true}');
    expect(plannerText(plannerStep('crudo', 'Señal: {"body":"ñ"}'))).toBe('Señal: {"body":"ñ"}');
    expect(plannerText(userStep('hola'))).toBeNull();
    expect(plannerText(Buffer.from([0xff, 0xff]))).toBeNull();
  });

  it('estado: pendiente mientras haya pasos sin terminar; lista con el último PLANNER_RESPONSE terminado', () => {
    const u = step(0, STEP_TYPE.USER_INPUT, STEP_STATUS.DONE, userStep('p'));
    expect(conversationState([])).toEqual({ state: 'pendiente', waiting: false });
    expect(conversationState([u])).toEqual({ state: 'pendiente', waiting: false });
    expect(conversationState([u, step(1, STEP_TYPE.PLANNER_RESPONSE, STEP_STATUS.GENERATING, plannerStep('a'))]).state).toBe('pendiente');
    expect(conversationState([u, step(1, 33, STEP_STATUS.WAITING, null)])).toEqual({ state: 'pendiente', waiting: true });
    // Una herramienta en curso después de una respuesta parcial: sigue pendiente.
    expect(conversationState([u, step(1, 15, 3, plannerStep('buscando')), step(2, 33, STEP_STATUS.RUNNING, null)]).state).toBe('pendiente');
    // Termina con una herramienta (aún sin respuesta final): pendiente.
    expect(conversationState([u, step(1, 15, 3, plannerStep('buscando')), step(2, 33, 3, null)]).state).toBe('pendiente');
    expect(conversationState([u, step(1, 15, 3, plannerStep('x')), step(2, 33, 3, null), step(3, 15, 3, plannerStep('{"ok":true}'))]))
      .toEqual({ state: 'lista', text: '{"ok":true}', steps: 4 });
    expect(conversationState([u, step(1, STEP_TYPE.ERROR_MESSAGE, 3, null)]).state).toBe('error');
    expect(conversationState([u, step(1, 15, STEP_STATUS.CANCELED, plannerStep('x'))]).state).toBe('error');
  });

  it('lee una conversación SQLite sintética en solo lectura', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ag-db-'));
    const dbPath = join(dir, 'c.db');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec('create table steps (idx integer primary key, step_type integer not null default 0, status integer not null default 0, step_payload blob)');
    const ins = db.prepare('insert into steps (idx, step_type, status, step_payload) values (?, ?, ?, ?)');
    ins.run(0, 14, 3, userStep('p'));
    ins.run(1, 15, 3, plannerStep('{"ok":true}'));
    db.close();
    const steps = readSteps(dbPath)!;
    expect(steps.map((s) => [s.idx, s.step_type, s.status])).toEqual([[0, 14, 3], [1, 15, 3]]);
    expect(conversationState(steps)).toMatchObject({ state: 'lista', text: '{"ok":true}' });
    expect(readSteps(join(dir, 'no-existe.db'))).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('hub de Antigravity', () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'ag-home-'));
    mkdirSync(join(home, 'daemon'));
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));
  const hub = (port: number, pid: number, mtime: number, extra: Record<string, unknown> = {}) => {
    const p = join(home, 'daemon', `hub_${port}.json`);
    writeFileSync(p, JSON.stringify({ pid, httpPort: port, httpsPort: 0, lsVersion: '2.43.0', csrfToken: `t${port}`, subclientType: 'hub', ...extra }));
    utimesSync(p, mtime, mtime);
  };

  it('elige el hub con proceso vivo; con varios, el más reciente', () => {
    hub(1001, 11, 1000);
    hub(1002, 22, 2000);
    hub(1003, 33, 3000);
    expect(findLiveHub(home, (pid) => pid !== 33)).toEqual({ pid: 22, httpPort: 1002, csrfToken: 't1002' });
  });

  it('sin hub vivo, sin carpeta o con archivos dañados → "Abre Antigravity"', () => {
    hub(1001, 11, 1000);
    writeFileSync(join(home, 'daemon', 'hub_9.json'), '{roto');
    expect(() => findLiveHub(home, () => false)).toThrow(NOT_OPEN);
    expect(() => findLiveHub(join(home, 'nada'), () => true)).toThrow(NOT_OPEN);
    hub(1004, 44, 1000, { csrfToken: '' });
    expect(() => findLiveHub(home, (pid) => pid === 44)).toThrow(NOT_OPEN);
  });
});

describe('runAntigravity', () => {
  const base = { file: 'ls.exe', prefixArgs: [], kind: 'mensaje' as const, system: 'S', user: 'U', model: 'flash', timeoutMs: 2000, env: { PATH: 'p' }, home: 'C:\\h', pollMs: 1, findHub: () => HUB };

  it('crea la conversación con modelo, título y token por entorno; espera dos sondeos iguales', async () => {
    const calls: RunOptions[] = [];
    const run = jest.fn(async (o: RunOptions) => (calls.push(o), ok(newConv)));
    const done = [step(0, 14, 3, userStep('p')), step(1, 15, 3, plannerStep('{"ok":true}'))];
    const reads = [null, [done[0]], done, done];
    const paths: string[] = [];
    const out = await runAntigravity({ ...base, run, readSteps: (p) => (paths.push(p), reads.shift() ?? done) });
    expect(out).toEqual({ ok: true, text: '{"ok":true}' });
    expect(paths).toHaveLength(4);
    expect(paths[0]).toBe(join('C:\\h', 'conversations', `${CONV}.db`));
    const args = calls[0].args;
    expect(args.slice(0, 4)).toEqual(['agentapi', 'new-conversation', '--model=flash', '--title=CRM · mensaje']);
    expect(args[4]).toContain('No ejecutes comandos');
    expect(args[4]).toContain('<instrucciones_del_sistema>\nS\n</instrucciones_del_sistema>');
    expect(calls[0].env).toMatchObject({ PATH: 'p', ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5555', ANTIGRAVITY_CSRF_TOKEN: HUB.csrfToken });
  });

  it('errores: app cerrada, prompt muy largo, salida sin id, tiempo agotado y aprobación pendiente', async () => {
    const run = jest.fn(async () => ok(newConv));
    expect(await runAntigravity({ ...base, run, findHub: () => { throw new Error(NOT_OPEN); } })).toMatchObject({ ok: false, error: NOT_OPEN });
    const long = await runAntigravity({ ...base, run, user: 'x'.repeat(ANTIGRAVITY_MAX_PROMPT) });
    expect(long).toMatchObject({ ok: false, error: expect.stringMatching(/supera el límite de 30000/) });
    expect(await runAntigravity({ ...base, run: async () => ok('{"response":{}}') })).toMatchObject({ ok: false, error: 'Antigravity no devolvió el id de la conversación' });
    let t = 0;
    const slow = await runAntigravity({ ...base, run, now: () => (t += 500), readSteps: () => [step(0, 14, 3, null), step(1, 15, STEP_STATUS.GENERATING, null)] });
    expect(slow).toMatchObject({ ok: false, error: 'Antigravity tardó más de 2 s' });
    t = 0;
    const waiting = await runAntigravity({ ...base, run, now: () => (t += 500), readSteps: () => [step(0, 14, 3, null), step(1, 21, STEP_STATUS.WAITING, null)] });
    expect(waiting).toMatchObject({ ok: false, error: expect.stringMatching(/esperando una aprobación/) });
    expect(run).toHaveBeenCalled();
  });

  it('abortado → "Worker detenido"', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    expect(await runAntigravity({ ...base, run: async () => ({ ...ok(''), aborted: true }), signal: ctrl.signal })).toMatchObject({ ok: false, aborted: true });
  });

  it('parseNewConversation y prompt de búsqueda', () => {
    expect(parseNewConversation(newConv)).toBe(CONV);
    expect(parseNewConversation('no json')).toBeNull();
    expect(parseNewConversation(JSON.stringify({ response: { newConversation: { conversationId: '../x' } } }))).toBeNull();
    expect(antigravityPrompt('busqueda', 'S', 'U')).toMatch(/Solo puedes usar la búsqueda web/);
  });
});

describe('preajuste antigravity en el worker', () => {
  const env = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'clave-super-secreta', USERPROFILE: 'C:\\Users\\u' };
  const job = { id: 'j1', kind: 'mensaje' as const, input: { system: 'S', user: 'U', meta: {} } };

  it('config: AI_CLI y AI_CLI_RESPALDO aceptan antigravity; modelo por defecto flash y validado', () => {
    expect(loadConfig({ ...env, AI_CLI: 'antigravity' })).toMatchObject({ cli: 'antigravity', antigravityModel: 'flash' });
    expect(loadConfig({ ...env, AI_CLI: 'claude', AI_CLI_RESPALDO: 'antigravity', AI_ANTIGRAVITY_MODEL: 'pro' })).toMatchObject({ cliBackup: 'antigravity', antigravityModel: 'pro' });
    expect(() => loadConfig({ ...env, AI_CLI: 'antigravity', AI_ANTIGRAVITY_MODEL: 'pro --yolo' })).toThrow(/AI_ANTIGRAVITY_MODEL/);
  });

  it('resolve: solo la ruta de instalación (no el lanzador del PATH) o AI_CLI_PATH', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ag-inst-'));
    const exe = join(dir, 'Programs', 'antigravity', 'resources', 'bin', 'language_server.exe');
    mkdirSync(join(exe, '..'), { recursive: true });
    writeFileSync(exe, '');
    const pathDir = join(dir, 'path');
    mkdirSync(pathDir);
    writeFileSync(join(pathDir, 'antigravity.exe'), '');
    expect(resolveCli('antigravity', 'antigravity', null, { env: { LOCALAPPDATA: dir, PATH: pathDir }, platform: 'win32' }).path).toBe(exe);
    expect(() => resolveCli('antigravity', 'antigravity', null, { env: { LOCALAPPDATA: join(dir, 'x'), PATH: pathDir }, platform: 'win32' })).toThrow(/No se encontró Antigravity/);
    rmSync(dir, { recursive: true, force: true });
  });

  it('executeJob: respaldo antigravity cuando falla claude; el token nunca aparece en errores', async () => {
    const config = loadConfig({ ...env, AI_CLI: 'claude', AI_CLI_RESPALDO: 'antigravity' });
    const runs: RunOptions[] = [];
    const run = async (o: RunOptions) => {
      runs.push(o);
      return runs.length === 1 ? { ...ok(''), code: 1, stderr: 'sin sesión' } : ok(newConv);
    };
    const done = [step(0, 14, 3, null), step(1, 15, 3, plannerStep('Listo: {"subject":null,"body":"hola","missing":[]}'))];
    const out = await executeJob(job, {
      config, sourceEnv: {}, run,
      resolve: () => ({ file: 'claude', prefixArgs: [], path: 'claude' }),
      resolveBackup: () => ({ file: 'ls.exe', prefixArgs: [], path: 'ls.exe' }),
      antigravityPollMs: 1, antigravityReadSteps: () => done, antigravityFindHub: () => HUB,
    });
    expect(out).toEqual({ status: 'listo', result: { subject: null, body: 'hola', missing: [] }, engine: 'antigravity' });
    expect(runs[1].file).toBe('ls.exe');

    const failing = await executeJob(job, {
      config: loadConfig({ ...env, AI_CLI: 'antigravity' }), sourceEnv: {},
      run: async () => ({ ...ok(''), code: 2, stderr: `rechazado ${HUB.csrfToken}` }),
      resolve: () => ({ file: 'ls.exe', prefixArgs: [], path: 'ls.exe' }),
      antigravityFindHub: () => HUB,
    });
    expect(failing.status).toBe('error');
    if (failing.status === 'error') {
      expect(failing.error).toMatch(/^Antigravity terminó con error \(código 2\)/);
      expect(failing.error).not.toContain(HUB.csrfToken);
    }
  });
});
