import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildChildEnv } from '../src/child-env';
import { loadConfig } from '../src/config';
import { executeJob, sanitize } from '../src/job';
import { runCli } from '../src/runner';

const FAKE = join(__dirname, 'fixtures', 'fake-cli.js');
const env = { ...process.env };
const run = (mode: string, over: Partial<Parameters<typeof runCli>[0]> = {}) =>
  runCli({ file: process.execPath, args: [FAKE, mode], stdin: 'hola', env, timeoutMs: 10_000, ...over });

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('runner (CLI falso)', () => {
  it('éxito: stdout, código 0, prompt por stdin, carpeta temporal vacía que se borra', async () => {
    const res = await run('env', { files: { 'opencode.json': '{}' } });
    expect(res).toMatchObject({ code: 0, timedOut: false, truncated: false, spawnError: null });
    const out = JSON.parse(res.stdout);
    expect(out.stdin).toBe('hola');
    expect(out.files).toEqual(['opencode.json']);
    expect(out.cwd).toMatch(/crm-ia-/);
    expect(existsSync(out.cwd)).toBe(false);
  });

  it('el CLI no recibe SUPABASE_* (entorno armado por buildChildEnv)', async () => {
    const config = loadConfig({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', AI_CLI: 'claude' });
    const res = await run('env', { env: buildChildEnv({ ...process.env, SUPABASE_SERVICE_ROLE_KEY: 'secreto', ANTHROPIC_API_KEY: 'sk-x' }, config) });
    const childEnv = JSON.parse(res.stdout).env;
    expect(Object.keys(childEnv).filter((k) => /^(SUPABASE_|ANTHROPIC_)/i.test(k))).toEqual([]);
    expect(childEnv.CLAUDE_CONFIG_DIR).toMatch(/\.claude-colectivo$/);
  });

  it('tiempo máximo: mata el árbol de procesos', async () => {
    const t0 = Date.now();
    const res = await run('sleep', { timeoutMs: 1500 });
    expect(res.timedOut).toBe(true);
    expect(Date.now() - t0).toBeLessThan(9000);
    const { grandchild } = JSON.parse(res.stdout.split('\n')[0]);
    await new Promise((r) => setTimeout(r, 1000));
    expect(alive(grandchild)).toBe(false);
  });

  it('código distinto de 0 → stderr capturado', async () => {
    const res = await run('fail');
    expect(res.code).toBe(3);
    expect(res.stderr).toContain('boom');
  });

  it('salida enorme → se corta en el tope', async () => {
    const res = await run('huge', { maxBytes: 1024 * 1024 });
    expect(res.truncated).toBe(true);
    expect(res.stdout.length).toBeLessThanOrEqual(1024 * 1024);
  });

  it('comando inexistente → spawnError ENOENT', async () => {
    const res = await runCli({ file: join(__dirname, 'no-existe.exe'), args: [], stdin: '', env, timeoutMs: 5000 });
    expect(res.spawnError).toBe('ENOENT');
  });

  it('abort (worker detenido) mata el proceso', async () => {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 500);
    const res = await run('sleep', { signal: ctrl.signal, timeoutMs: 10_000 });
    expect(res.aborted).toBe(true);
  });
});

describe('executeJob', () => {
  const config = loadConfig({ SUPABASE_URL: 'https://proyecto.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'clave-super-secreta', AI_CLI: 'custom', AI_CLI_COMMAND: 'fake' });
  const deps = (mode: string, over: Record<string, unknown> = {}) => ({
    config: { ...config, timeouts: { mensaje: 1500, busqueda: 1500 } },
    sourceEnv: process.env,
    resolve: () => ({ file: process.execPath, prefixArgs: [FAKE, mode], path: 'fake' }),
    ...over,
  });
  const job = (input: unknown = { system: 'S', user: 'U', meta: {} }) => ({ id: 'j1', kind: 'mensaje' as const, input: input as any });

  it('listo: extrae el JSON del sobre', async () => {
    const out = await executeJob(job(), deps('envelope'));
    expect(out).toEqual({ status: 'listo', result: { subject: null, body: `recibí ${'<instrucciones_del_sistema>\nS\n</instrucciones_del_sistema>\n\nU\n'.length} caracteres`, missing: [], args: [] }, engine: 'custom' });
  });

  it('listo con texto plano y llaves en cadenas', async () => {
    expect(await executeJob(job(), deps('plain'))).toEqual({ status: 'listo', result: { candidates: [{ name: 'A {x}' }] }, engine: 'custom' });
  });

  it('errores cortos en español, sin secretos', async () => {
    const fail = await executeJob(job(), deps('fail'));
    expect(fail.status).toBe('error');
    if (fail.status === 'error') {
      expect(fail.error).toMatch(/^El CLI de IA terminó con error \(código 3\): boom/);
      expect(fail.error).not.toContain('sk-abcdefghijklmnop');
      expect(fail.error.length).toBeLessThanOrEqual(300);
    }
    expect(await executeJob(job(), deps('sleep'))).toEqual({ status: 'error', error: 'El CLI de IA tardó más de 2 s', engine: 'custom' });
    expect(await executeJob(job(), deps('huge'))).toEqual({ status: 'error', error: 'La salida del CLI de IA superó 2 MB', engine: 'custom' });
    expect(await executeJob(job(), deps('other'))).toEqual({ status: 'listo', result: {}, engine: 'custom' });
    expect(await executeJob(job({ system: 'S' }), deps('envelope'))).toEqual({ status: 'error', error: 'Trabajo sin prompt', engine: 'custom' });
    expect(
      await executeJob(job(), deps('x', { resolve: () => { throw new Error('No se encontró el CLI'); } })),
    ).toEqual({ status: 'error', error: 'No se encontró el CLI', engine: 'custom' });
  });

  it('sanitize oculta claves conocidas, JWT y sk-…', () => {
    const t = sanitize('a clave-super-secreta b eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.abcdefghijk sk-ant-12345678 token=abc', ['clave-super-secreta']);
    expect(t).toBe('a [oculto] b [oculto] [oculto] [oculto]');
    expect(sanitize('x'.repeat(1000)).length).toBe(300);
  });
});
