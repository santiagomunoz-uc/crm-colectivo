import http from 'node:http';
import { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config';
import { executeJob } from '../src/job';
import {
  chooseModel, detectOpencodeApp, OpencodeAppServer, OpencodeClient, parseModel, permissionRuleset, runOpencode, toolsMap,
} from '../src/opencode';

type Req = { method: string; path: string; query: URLSearchParams; body: any; auth?: string };

/** Servidor falso con los endpoints de OpenCode que usa el worker. */
function fakeOpencode(opts: { reply?: (body: any) => any; delayMs?: number; providers?: any; pending?: any[] } = {}) {
  const reqs: Req[] = [];
  const pending = opts.pending ?? [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const url = new URL(req.url!, 'http://x');
      const r: Req = { method: req.method!, path: url.pathname, query: url.searchParams, body: raw ? JSON.parse(raw) : undefined, auth: req.headers.authorization };
      reqs.push(r);
      const json = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
      if (r.auth !== 'Basic ' + Buffer.from('opencode:secreto').toString('base64')) return json({ error: 'no' }, 401);
      if (r.path === '/global/health') return json({ healthy: true });
      if (r.path === '/config/providers') return json(opts.providers ?? { providers: [], default: { opencode: 'big-pickle' } });
      if (r.method === 'POST' && r.path === '/session') return json({ id: 'ses_1', permission: r.body.permission });
      if (r.method === 'GET' && r.path === '/permission') return json(pending.splice(0));
      if (r.method === 'POST' && /^\/permission\/[^/]+\/reply$/.test(r.path)) return json(true);
      if (r.method === 'POST' && r.path === '/session/ses_1/message') {
        const send = () => json(opts.reply ? opts.reply(r.body) : { info: { role: 'assistant' }, parts: [{ type: 'text', text: '{"ok":true}' }] });
        if (opts.delayMs) setTimeout(send, opts.delayMs);
        else send();
        return;
      }
      if (r.method === 'GET' && r.path === '/session/ses_1/message') return json([{ info: { role: 'user' }, parts: [] }, { info: { role: 'assistant' }, parts: [{ type: 'text', text: 'Al final: {"body":"de la lista"}' }] }]);
      if (r.path === '/session/ses_1/abort') return json(true);
      if (r.method === 'DELETE' && r.path === '/session/ses_1') return json(true);
      json({ error: 'not found' }, 404);
    });
  });
  return {
    reqs,
    async start() {
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
      const port = (server.address() as AddressInfo).port;
      return new OpencodeClient({ baseUrl: `http://127.0.0.1:${port}`, password: 'secreto' });
    },
    close: () => new Promise<void>((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
  };
}

describe('OpenCode por HTTP', () => {
  let fake: ReturnType<typeof fakeOpencode>;
  afterEach(async () => fake?.close());

  it('mensaje: sesión sin herramientas, sistema + usuario, modelo predeterminado del servidor, borra la sesión', async () => {
    fake = fakeOpencode({ reply: () => ({ info: { role: 'assistant' }, parts: [{ type: 'reasoning', text: 'x' }, { type: 'text', text: 'Listo:\n```json\n{"subject":null,"body":"hola","missing":[]}\n```' }, { type: 'text', text: 'ignorar', synthetic: true }] }) });
    const client = await fake.start();
    const out = await runOpencode({ client, kind: 'mensaje', system: 'SIS', user: 'USR', timeoutMs: 5000, model: null });
    expect(out).toEqual({ ok: true, text: 'Listo:\n```json\n{"subject":null,"body":"hola","missing":[]}\n```', model: 'opencode/big-pickle' });

    const session = fake.reqs.find((r) => r.method === 'POST' && r.path === '/session')!;
    expect(session.body.permission).toEqual([{ permission: '*', pattern: '*', action: 'deny' }]);
    const dir = session.query.get('directory')!;
    expect(dir).toMatch(/crm-ia-oc-/);
    const msg = fake.reqs.find((r) => r.path === '/session/ses_1/message')!;
    expect(msg.body).toEqual({ parts: [{ type: 'text', text: 'USR' }], system: 'SIS', tools: toolsMap('mensaje'), model: { providerID: 'opencode', modelID: 'big-pickle' } });
    expect(Object.values(msg.body.tools).every((v) => v === false)).toBe(true);
    expect(msg.query.get('directory')).toBe(dir);
    expect(fake.reqs.some((r) => r.method === 'DELETE' && r.path === '/session/ses_1')).toBe(true);
  });

  it('búsqueda: solo webfetch/websearch; AI_OPENCODE_MODEL manda; respaldo a la lista de mensajes', async () => {
    fake = fakeOpencode({ reply: () => ({ info: { role: 'assistant' }, parts: [] }) });
    const client = await fake.start();
    const out = await runOpencode({ client, kind: 'busqueda', system: 'S', user: 'U', timeoutMs: 5000, model: 'anthropic/claude-x' });
    expect(out).toEqual({ ok: true, text: 'Al final: {"body":"de la lista"}', model: 'anthropic/claude-x' });
    const msg = fake.reqs.find((r) => r.path === '/session/ses_1/message' && r.method === 'POST')!;
    expect(msg.body.model).toEqual({ providerID: 'anthropic', modelID: 'claude-x' });
    expect(Object.entries(msg.body.tools).filter(([, v]) => v).map(([k]) => k).sort()).toEqual(['webfetch', 'websearch']);
    expect(fake.reqs.find((r) => r.path === '/session')!.body.permission).toEqual(permissionRuleset('busqueda'));
    expect(fake.reqs.some((r) => r.path === '/config/providers')).toBe(false);
  });

  it('rechaza los permisos pendientes de su sesión (y no los de otras)', async () => {
    fake = fakeOpencode({ delayMs: 400, pending: [{ id: 'per_a', sessionID: 'ses_1' }, { id: 'per_b', sessionID: 'ses_otra' }] });
    const client = await fake.start();
    await runOpencode({ client, kind: 'busqueda', system: 'S', user: 'U', timeoutMs: 5000, model: null, permissionPollMs: 50 });
    const replies = fake.reqs.filter((r) => r.path.startsWith('/permission/'));
    expect(replies.map((r) => [r.path, r.body])).toEqual([['/permission/per_a/reply', { reply: 'reject' }]]);
  });

  it('tiempo máximo → aborta la sesión, la borra y devuelve error', async () => {
    fake = fakeOpencode({ delayMs: 3000 });
    const client = await fake.start();
    const out = await runOpencode({ client, kind: 'mensaje', system: 'S', user: 'U', timeoutMs: 300, model: null });
    expect(out).toEqual({ ok: false, error: 'OpenCode tardó más de 0 s' });
    expect(fake.reqs.some((r) => r.path === '/session/ses_1/abort')).toBe(true);
    expect(fake.reqs.some((r) => r.method === 'DELETE')).toBe(true);
  });

  it('error del modelo y servidor caído', async () => {
    fake = fakeOpencode({ reply: () => ({ info: { role: 'assistant', error: { name: 'ProviderAuthError', data: { message: 'clave sk-xxxxxxxxxxxx' } } }, parts: [] }) });
    const client = await fake.start();
    expect(await runOpencode({ client, kind: 'mensaje', system: 'S', user: 'U', timeoutMs: 5000, model: null })).toEqual({ ok: false, error: 'OpenCode informó un error (ProviderAuthError)' });
    const bad = new OpencodeClient({ baseUrl: 'http://127.0.0.1:1', password: 'x' });
    expect(await runOpencode({ client: bad, kind: 'mensaje', system: 'S', user: 'U', timeoutMs: 2000, model: 'a/b' })).toEqual({ ok: false, error: 'No se pudo hablar con el servidor de OpenCode' });
  });

  it('executeJob con opencode-server: extrae el JSON', async () => {
    fake = fakeOpencode({ reply: () => ({ info: { role: 'assistant' }, parts: [{ type: 'text', text: 'ok {"candidates":[]}' }] }) });
    const client = await fake.start();
    const config = loadConfig({ SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k', AI_CLI: 'opencode-server', AI_OPENCODE_URL: client.baseUrl, AI_OPENCODE_PASSWORD: 'secreto' });
    const res = await executeJob(
      { id: 'j', kind: 'busqueda', input: { system: 'S', user: 'U' } },
      { config, sourceEnv: {}, resolve: () => { throw new Error('no'); }, opencode: async () => client },
    );
    expect(res).toEqual({ status: 'listo', result: { candidates: [] }, engine: 'opencode-server' });
    expect(await executeJob({ id: 'j', kind: 'mensaje', input: { system: 'S', user: 'U' } }, { config, sourceEnv: {}, resolve: () => { throw new Error('no'); }, opencode: async () => { throw new Error('El servidor de OpenCode no responde'); } }))
      .toEqual({ status: 'error', error: 'El servidor de OpenCode no responde', engine: 'opencode-server' });
  });

  it('modelos', async () => {
    expect(parseModel('opencode/big-pickle')).toEqual({ providerID: 'opencode', modelID: 'big-pickle' });
    expect(parseModel('openrouter/meta/llama')).toEqual({ providerID: 'openrouter', modelID: 'meta/llama' });
    expect(parseModel('sin-barra')).toBeNull();
    fake = fakeOpencode({ providers: { providers: [], default: { a: 'x', b: 'y' } } });
    const client = await fake.start();
    expect(await chooseModel(client, null)).toBeNull(); // varios → el servidor elige
  });
});

describe('servidor de la app de escritorio', () => {
  const FAKE_LAUNCH = join(__dirname, 'fixtures', 'fake-opencode-launch.js');

  it('detección: carpeta por defecto o AI_OPENCODE_APP_DIR; mensaje claro si no está', () => {
    const root = mkdtempSync(join(tmpdir(), 'ocapp-'));
    const dir = join(root, 'Programs', '@opencode-aidesktop');
    mkdirSync(join(dir, 'resources'), { recursive: true });
    writeFileSync(join(dir, 'OpenCode.exe'), 'x');
    expect(() => detectOpencodeApp({ LOCALAPPDATA: root }, null)).toThrow(/AI_OPENCODE_APP_DIR/);
    writeFileSync(join(dir, 'resources', 'app.asar'), 'x');
    expect(detectOpencodeApp({ LOCALAPPDATA: root }, null)).toEqual({ exe: join(dir, 'OpenCode.exe'), asar: join(dir, 'resources', 'app.asar') });
    expect(detectOpencodeApp({}, dir).exe).toBe(join(dir, 'OpenCode.exe'));
    rmSync(root, { recursive: true, force: true });
  });

  it('arranca con puerto libre y contraseña, ELECTRON_RUN_AS_NODE=1 sin SUPABASE_*, se reinicia si muere y se detiene', async () => {
    const srv = new OpencodeAppServer({
      exe: process.execPath, launchScript: FAKE_LAUNCH, asar: 'ok',
      env: { ...process.env, SUPABASE_SERVICE_ROLE_KEY: 'no' }, restartDelayMs: 100, healthTimeoutMs: 10_000,
    });
    const c1 = await srv.client();
    const health = await c1.request<any>('GET', '/global/health');
    expect(health).toEqual({ healthy: true, electron: '1', supa: [] });
    expect(c1.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    process.kill(srv.pid!);
    let c2: OpencodeClient | null = null;
    for (let i = 0; i < 50 && !c2; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (srv.restarts > 0) c2 = await srv.client().catch(() => null);
    }
    expect(c2).not.toBeNull();
    expect(await c2!.healthy()).toBe(true);
    await srv.stop();
    expect(await c2!.healthy(500)).toBe(false);
    await expect(srv.client()).rejects.toThrow('detenido');
  });

  it('sin salud a tiempo → error y mata el proceso', async () => {
    const srv = new OpencodeAppServer({ exe: process.execPath, launchScript: FAKE_LAUNCH, asar: 'never', env: process.env, healthTimeoutMs: 1000 });
    await expect(srv.client()).rejects.toThrow('El servidor de OpenCode no arrancó en 1 s');
    await srv.stop();
  });
});

import { providerBlock } from '../src/opencode';
describe('providerBlock', () => {
  it('detecta el plan gratis agotado', () => {
    const m = providerBlock({ type: 'retry', message: 'Free usage exceeded', action: { reason: 'free_tier_limit', provider: 'opencode' } });
    expect(m).toMatch(/agotó su plan gratis/);
    expect(m).toMatch(/opencode/);
  });
  it('ignora estados normales', () => {
    expect(providerBlock({ type: 'busy' })).toBeNull();
    expect(providerBlock({ type: 'retry' })).toBeNull();
    expect(providerBlock(undefined)).toBeNull();
  });
});
