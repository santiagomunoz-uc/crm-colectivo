import { loadConfig } from '../src/config';
import { JobOutcome } from '../src/job';
import { Worker } from '../src/worker';

/** Supabase falso: registra upserts/updates y entrega trabajos por rpc. */
function fakeDb(jobs: any[]) {
  const calls: { op: string; table: string; payload?: any; filters: [string, any][]; opts?: any }[] = [];
  const rpcCalls: any[] = [];
  const builder = (op: string, table: string, payload?: any, opts?: any) => {
    const entry = { op, table, payload, filters: [] as [string, any][], opts };
    calls.push(entry);
    const q: any = {
      eq: (c: string, v: any) => (entry.filters.push([c, v]), q),
      then: (ok: any) => Promise.resolve({ data: null, error: null }).then(ok),
    };
    return q;
  };
  return {
    calls,
    rpcCalls,
    from: (table: string) => ({
      upsert: (payload: any, opts: any) => builder('upsert', table, payload, opts),
      update: (payload: any) => builder('update', table, payload),
    }),
    rpc: async (fn: string, args: any) => {
      rpcCalls.push({ fn, args });
      const j = jobs.shift();
      return { data: j ? [j] : [], error: null };
    },
  };
}

const config = loadConfig({ SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k', WORKER_ID: 'pc-test', AI_CLI: 'opencode' });
const silent = { info: () => undefined, error: () => undefined };
const job = { id: 'j1', kind: 'mensaje', input: { system: 'S', user: 'U', meta: {} } };

describe('bucle del worker', () => {
  it('claim → ejecuta → guarda listo (solo si sigue en_proceso)', async () => {
    const db = fakeDb([job]);
    const execute = jest.fn(async (): Promise<JobOutcome> => ({ status: 'listo', result: { body: 'hola' } }));
    const w = new Worker({ db, config, sourceEnv: {}, resolve: () => ({ file: 'x', prefixArgs: [], path: 'x' }), version: '1.0.0', log: silent, execute });
    expect(await w.tick()).toBe(true);
    expect(db.rpcCalls).toEqual([{ fn: 'claim_ai_job', args: { p_worker: 'pc-test' } }]);
    expect(execute).toHaveBeenCalledWith(job, expect.objectContaining({ config }));
    const upd = db.calls.find((c) => c.op === 'update')!;
    expect(upd.table).toBe('ai_jobs');
    expect(upd.payload).toMatchObject({ status: 'listo', result: { body: 'hola' }, error: null, finished_at: expect.any(String) });
    expect(upd.filters).toEqual([['id', 'j1'], ['status', 'en_proceso']]);
    expect(await w.tick()).toBe(false);
  });

  it('error del CLI → status error con mensaje', async () => {
    const db = fakeDb([job]);
    const w = new Worker({
      db, config, sourceEnv: {}, resolve: () => ({ file: 'x', prefixArgs: [], path: 'x' }), version: '1', log: silent,
      execute: async () => ({ status: 'error', error: 'El CLI de IA tardó más de 120 s' }),
    });
    await w.tick();
    expect(db.calls.find((c) => c.op === 'update')!.payload).toMatchObject({ status: 'error', result: null, error: 'El CLI de IA tardó más de 120 s' });
  });

  it('latido: upsert en ai_workers con id, motor, host y versión', async () => {
    const db = fakeDb([]);
    const w = new Worker({ db, config, sourceEnv: {}, resolve: () => ({ file: 'x', prefixArgs: [], path: 'x' }), version: '1.2.3', log: silent });
    await w.heartbeat();
    const hb = db.calls.find((c) => c.op === 'upsert')!;
    expect(hb.table).toBe('ai_workers');
    expect(hb.payload).toMatchObject({ id: 'pc-test', engine: 'opencode', host: expect.any(String), version: '1.2.3', last_seen_at: expect.any(String) });
    expect(hb.opts).toEqual({ onConflict: 'id' });
  });

  it('start/stop: late, sondea y al detenerse marca el trabajo en curso "Worker detenido"', async () => {
    const db = fakeDb([job]);
    let started!: () => void;
    const running = new Promise<void>((r) => (started = r));
    const execute = jest.fn(
      (_j: unknown, deps: { signal?: AbortSignal }) =>
        new Promise<JobOutcome>((resolve) => {
          started();
          deps.signal!.addEventListener('abort', () => resolve({ status: 'error', error: 'Worker detenido' }));
        }),
    );
    const w = new Worker({
      db, config, sourceEnv: {}, resolve: () => ({ file: 'x', prefixArgs: [], path: 'x' }), version: '1', log: silent,
      execute, heartbeatMs: 50, pollMs: 20,
    });
    const loop = w.start();
    await running;
    await new Promise((r) => setTimeout(r, 120));
    await w.stop();
    await loop;
    expect(db.calls.filter((c) => c.op === 'upsert').length).toBeGreaterThanOrEqual(2);
    expect(db.calls.find((c) => c.op === 'update')!.payload).toMatchObject({ status: 'error', error: 'Worker detenido' });
    const polls = db.rpcCalls.length;
    await new Promise((r) => setTimeout(r, 100));
    expect(db.rpcCalls.length).toBe(polls);
  });
});

describe('worker con CLI de respaldo', () => {
  const resolve = () => ({ file: 'x', prefixArgs: [], path: 'x' });
  const withBackup = loadConfig({ SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k', WORKER_ID: 'pc-test', AI_CLI: 'claude', AI_CLI_RESPALDO: 'gemini' });

  it('latido: motor "claude+gemini" solo si el respaldo está activo', async () => {
    const db = fakeDb([]);
    await new Worker({ db, config: withBackup, sourceEnv: {}, resolve, resolveBackup: resolve, version: '1', log: silent }).heartbeat();
    await new Worker({ db, config: withBackup, sourceEnv: {}, resolve, version: '1', log: silent }).heartbeat();
    const ups = db.calls.filter((c) => c.op === 'upsert');
    expect(ups.map((c) => c.payload.engine)).toEqual(['claude+gemini', 'claude']);
    expect(Object.keys(ups[0].payload).sort()).toEqual(['engine', 'host', 'id', 'last_seen_at', 'version']);
  });

  it('resultado del respaldo: se anota en el log y se guarda igual que siempre (sin columnas nuevas)', async () => {
    const db = fakeDb([job]);
    const lines: string[] = [];
    const w = new Worker({
      db, config: withBackup, sourceEnv: {}, resolve, resolveBackup: resolve, version: '1',
      log: { info: (m) => lines.push(m), error: (m) => lines.push(m) },
      execute: async () => ({ status: 'listo', result: { body: 'x' }, engine: 'gemini' }),
    });
    await w.tick();
    const upd = db.calls.find((c) => c.op === 'update')!;
    expect(Object.keys(upd.payload).sort()).toEqual(['error', 'finished_at', 'result', 'status']);
    expect(upd.payload.result).toEqual({ body: 'x' });
    expect(lines.join('\n')).toMatch(/Trabajo j1 \(mensaje\): listo · motor gemini/);
  });
});
