/**
 * Motor OpenCode por HTTP: el servidor de la app de escritorio (`opencode-app`, lo arranca el worker sin ventana)
 * o un `opencode serve` ya corriendo (`opencode-server`). Solo usa campos del OpenAPI del servidor.
 */
import { ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobKind } from './config';
import { killTree } from './runner';

// ───────────── Cliente HTTP ─────────────

export class OpencodeHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface OpencodeClientOptions {
  baseUrl: string;
  username?: string;
  password?: string | null;
  fetchImpl?: typeof fetch;
}

export class OpencodeClient {
  readonly baseUrl: string;
  private readonly auth: string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: OpencodeClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.auth = opts.password ? `Basic ${Buffer.from(`${opts.username ?? 'opencode'}:${opts.password}`).toString('base64')}` : null;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async request<T>(method: string, path: string, opts: { query?: Record<string, string>; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);
    const headers: Record<string, string> = { accept: 'application/json' };
    if (this.auth) headers.authorization = this.auth;
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const res = await this.fetchImpl(url, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new OpencodeHttpError(res.status, `OpenCode respondió ${res.status} en ${method} ${path}`);
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  }

  async healthy(timeoutMs = 3000): Promise<boolean> {
    try {
      const h = await this.request<{ healthy?: boolean }>('GET', '/global/health', { signal: AbortSignal.timeout(timeoutMs) });
      return h?.healthy === true;
    } catch {
      return false;
    }
  }
}

// ───────────── Permisos y herramientas ─────────────

/** Herramientas conocidas de OpenCode; en `tools` se apagan todas salvo las web en búsqueda. */
export const OPENCODE_TOOLS = [
  'bash', 'edit', 'write', 'read', 'grep', 'glob', 'list', 'patch', 'multiedit', 'apply_patch', 'task', 'todowrite', 'todoread',
  'skill', 'lsp', 'question', 'codesearch', 'webfetch', 'websearch',
];
export const OPENCODE_WEB_TOOLS = ['webfetch', 'websearch'];

/** Reglas de permiso de la sesión (`PermissionRuleset`): todo negado; en búsqueda, solo lectura web. */
export function permissionRuleset(kind: JobKind) {
  const rules: { permission: string; pattern: string; action: 'allow' | 'deny' }[] = [{ permission: '*', pattern: '*', action: 'deny' }];
  if (kind === 'busqueda') for (const p of OPENCODE_WEB_TOOLS) rules.push({ permission: p, pattern: '*', action: 'allow' });
  return rules;
}

export function toolsMap(kind: JobKind): Record<string, boolean> {
  return Object.fromEntries(OPENCODE_TOOLS.map((t) => [t, kind === 'busqueda' && OPENCODE_WEB_TOOLS.includes(t)]));
}

/** `proveedor/modelo` → `{ providerID, modelID }`. */
export function parseModel(v: string | null | undefined): { providerID: string; modelID: string } | null {
  const t = (v ?? '').trim();
  const i = t.indexOf('/');
  if (i <= 0 || i === t.length - 1) return null;
  return { providerID: t.slice(0, i), modelID: t.slice(i + 1) };
}

/**
 * Modelo a usar: `AI_OPENCODE_MODEL`, o el predeterminado del servidor (`/config/providers` → `default`) si hay uno solo;
 * con varios, se deja que el servidor elija con su propia configuración (null).
 */
export async function chooseModel(client: OpencodeClient, configured: string | null, directory?: string) {
  const explicit = parseModel(configured);
  if (explicit) return explicit;
  try {
    const p = await client.request<{ default?: Record<string, string> }>('GET', '/config/providers', directory ? { query: { directory } } : {});
    const entries = Object.entries(p?.default ?? {}).filter(([, m]) => typeof m === 'string' && m);
    if (entries.length === 1) return { providerID: entries[0][0], modelID: entries[0][1] };
  } catch {
    /* el servidor elige */
  }
  return null;
}

// ───────────── Ejecución de un trabajo ─────────────

export type OpencodeRun = { ok: true; text: string; model: string | null } | { ok: false; error: string };

interface Part {
  type?: string;
  text?: string;
  synthetic?: boolean;
  ignored?: boolean;
}
interface MessageWithParts {
  info?: { role?: string; error?: { name?: string; data?: { message?: string } } };
  parts?: Part[];
}

const textOf = (parts: Part[] | undefined) =>
  (parts ?? [])
    .filter((p) => p && p.type === 'text' && typeof p.text === 'string' && !p.synthetic && !p.ignored)
    .map((p) => p.text)
    .join('\n')
    .trim();

/** Estado de sesión de OpenCode cuando el proveedor obliga a reintentar. */
export interface RetryStatus {
  type?: string;
  message?: string;
  action?: { reason?: string; provider?: string; title?: string };
}

/** Si OpenCode está reintentando por un límite del proveedor, devuelve el mensaje para el CRM; si no, null. */
export function providerBlock(st: RetryStatus | undefined): string | null {
  if (!st || st.type !== 'retry' || !st.action?.reason) return null;
  const who = st.action.provider ? ` (${String(st.action.provider).slice(0, 40)})` : '';
  if (/free|limit|quota/i.test(st.action.reason)) {
    return `El proveedor de OpenCode${who} agotó su plan gratis. En la app de OpenCode configura otro proveedor o modelo (o ponlo en AI_OPENCODE_MODEL).`;
  }
  return `El proveedor de OpenCode${who} no está disponible: ${String(st.message ?? st.action.reason).slice(0, 120)}`;
}

export interface RunOpencodeOptions {
  client: OpencodeClient;
  kind: JobKind;
  system: string;
  user: string;
  timeoutMs: number;
  model: string | null;
  signal?: AbortSignal;
  /** Cada cuánto se revisan permisos pendientes (para rechazarlos). */
  permissionPollMs?: number;
}

export async function runOpencode(opts: RunOpencodeOptions): Promise<OpencodeRun> {
  const { client, kind } = opts;
  const directory = await mkdtemp(join(tmpdir(), 'crm-ia-oc-'));
  const q = { directory };
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, opts.timeoutMs);
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  if (opts.signal?.aborted) ctrl.abort();

  let sessionID: string | null = null;
  let poller: NodeJS.Timeout | null = null;
  let providerError: string | null = null;
  try {
    const model = await chooseModel(client, opts.model, directory);
    const session = await client.request<{ id?: string }>('POST', '/session', {
      query: q,
      body: { title: `CRM · ${kind}`, permission: permissionRuleset(kind) },
      signal: ctrl.signal,
    });
    if (!session?.id) return { ok: false, error: 'OpenCode no creó la sesión' };
    sessionID = session.id;

    // Cualquier permiso que llegue (no debería: todo está negado) se rechaza.
    // Además se vigila el estado: si el proveedor pide reintentar por un límite (p. ej. plan gratis agotado),
    // se corta ya con un mensaje claro en vez de esperar al tiempo máximo.
    const rejectPending = async () => {
      try {
        const pending = await client.request<{ id: string; sessionID: string }[]>('GET', '/permission', { query: q });
        for (const p of Array.isArray(pending) ? pending : []) {
          if (p.sessionID === sessionID) await client.request('POST', `/permission/${encodeURIComponent(p.id)}/reply`, { query: q, body: { reply: 'reject' } });
        }
      } catch {
        /* reintenta en el siguiente ciclo */
      }
      try {
        const status = await client.request<Record<string, RetryStatus>>('GET', '/session/status', { query: q });
        const mine = sessionID ? status?.[sessionID] : undefined;
        const blocking = providerBlock(mine);
        if (blocking && !providerError) {
          providerError = blocking;
          ctrl.abort();
        }
      } catch {
        /* reintenta en el siguiente ciclo */
      }
    };
    poller = setInterval(() => void rejectPending(), opts.permissionPollMs ?? 1000);

    const body: Record<string, unknown> = {
      parts: [{ type: 'text', text: opts.user }],
      system: opts.system,
      tools: toolsMap(kind),
    };
    if (model) body.model = model;
    let reply: MessageWithParts;
    try {
      reply = await client.request<MessageWithParts>('POST', `/session/${encodeURIComponent(sessionID)}/message`, { query: q, body, signal: ctrl.signal });
    } catch (e) {
      if (ctrl.signal.aborted) {
        await client.request('POST', `/session/${encodeURIComponent(sessionID)}/abort`, { query: q }).catch(() => undefined);
        if (providerError) return { ok: false, error: providerError };
        if (timedOut) return { ok: false, error: `OpenCode tardó más de ${Math.round(opts.timeoutMs / 1000)} s` };
        return { ok: false, error: 'Worker detenido' };
      }
      return { ok: false, error: e instanceof OpencodeHttpError ? e.message : 'No se pudo hablar con el servidor de OpenCode' };
    }

    const err = reply?.info?.error;
    if (err) return { ok: false, error: `OpenCode informó un error (${String(err.name ?? 'error').slice(0, 60)})` };
    let text = textOf(reply?.parts);
    if (!text) {
      const all = await client.request<MessageWithParts[]>('GET', `/session/${encodeURIComponent(sessionID)}/message`, { query: q }).catch(() => []);
      const last = [...(Array.isArray(all) ? all : [])].reverse().find((m) => m?.info?.role === 'assistant');
      text = textOf(last?.parts);
    }
    if (!text) return { ok: false, error: 'OpenCode no devolvió texto' };
    return { ok: true, text, model: model ? `${model.providerID}/${model.modelID}` : null };
  } catch (e) {
    if (providerError) return { ok: false, error: providerError };
    if (ctrl.signal.aborted) return { ok: false, error: timedOut ? `OpenCode tardó más de ${Math.round(opts.timeoutMs / 1000)} s` : 'Worker detenido' };
    return { ok: false, error: e instanceof OpencodeHttpError ? e.message : 'No se pudo hablar con el servidor de OpenCode' };
  } finally {
    clearTimeout(timer);
    if (poller) clearInterval(poller);
    opts.signal?.removeEventListener('abort', onAbort);
    if (sessionID) await client.request('DELETE', `/session/${encodeURIComponent(sessionID)}`, { query: q }).catch(() => undefined);
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}

// ───────────── Servidor de la app de escritorio ─────────────

export interface OpencodeApp {
  exe: string;
  asar: string;
}

export class OpencodeAppNotFoundError extends Error {}

/** OpenCode Desktop: `%LOCALAPPDATA%\Programs\@opencode-aidesktop` (o `AI_OPENCODE_APP_DIR`). */
export function detectOpencodeApp(env: NodeJS.ProcessEnv, appDir: string | null): OpencodeApp {
  const dir = appDir ?? (env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', '@opencode-aidesktop') : null);
  const exe = dir ? join(dir, 'OpenCode.exe') : '';
  const asar = dir ? join(dir, 'resources', 'app.asar') : '';
  const ok = (p: string) => {
    try {
      return !!p && existsSync(p) && statSync(p).isFile();
    } catch {
      return false;
    }
  };
  if (!dir || !ok(exe) || !ok(asar)) {
    throw new OpencodeAppNotFoundError(
      `No se encontró OpenCode Desktop${dir ? ` en ${dir}` : ''}. Instala la app, o pon su carpeta en AI_OPENCODE_APP_DIR ` +
        '(la que contiene OpenCode.exe y resources\\app.asar). También puedes usar AI_CLI=opencode-server con un "opencode serve".',
    );
  }
  return { exe, asar };
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

export interface AppServerOptions {
  /** Ejecutable (OpenCode.exe; en pruebas, node). */
  exe: string;
  /** Script de arranque (assets/opencode-launch.mjs). */
  launchScript: string;
  asar: string;
  env: NodeJS.ProcessEnv;
  healthTimeoutMs?: number;
  restartDelayMs?: number;
  log?: { info(m: string): void; error(m: string): void };
  fetchImpl?: typeof fetch;
}

/** Arranca y vigila el servidor de la app (puerto libre en 127.0.0.1, contraseña aleatoria). */
export class OpencodeAppServer {
  private child: ChildProcess | null = null;
  private clientRef: OpencodeClient | null = null;
  private ready: Promise<OpencodeClient> | null = null;
  private stopping = false;
  restarts = 0;

  constructor(private readonly opts: AppServerOptions) {}

  get pid(): number | undefined {
    return this.child?.pid;
  }

  /** Cliente listo (espera el arranque o el reinicio en curso). */
  client(): Promise<OpencodeClient> {
    if (this.stopping) return Promise.reject(new Error('Servidor de OpenCode detenido'));
    return this.ready ?? this.relaunch();
  }

  private relaunch(): Promise<OpencodeClient> {
    const p = this.launch();
    this.ready = p;
    p.catch(() => {
      if (this.ready === p) this.ready = null;
    });
    return p;
  }

  private async launch(): Promise<OpencodeClient> {
    const port = await freePort();
    const password = randomUUID();
    const env: NodeJS.ProcessEnv = { ...this.opts.env, ELECTRON_RUN_AS_NODE: '1' };
    for (const k of Object.keys(env)) if (/^SUPABASE_/i.test(k)) delete env[k];
    const child = spawn(this.opts.exe, [this.opts.launchScript, this.opts.asar, String(port), password], {
      env,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    let stderr = '';
    child.stderr?.on('data', (b: Buffer) => (stderr = (stderr + b.toString('utf8')).slice(-300)));
    child.stdout?.on('data', () => undefined);
    child.on('error', () => undefined);
    child.on('exit', (code) => {
      if (this.child !== child) return;
      const tail = stderr.replace(/\s+/g, ' ').trim().slice(-200);
      this.child = null;
      this.ready = null;
      this.clientRef = null;
      if (this.stopping) return;
      this.restarts++;
      this.opts.log?.error(`El servidor de OpenCode se cerró (código ${code ?? '—'})${tail ? `: ${tail}` : ''}; se reiniciará.`);
      setTimeout(() => {
        if (!this.stopping && !this.ready) void this.relaunch().catch(() => undefined);
      }, this.opts.restartDelayMs ?? 2000).unref();
    });

    const client = new OpencodeClient({ baseUrl: `http://127.0.0.1:${port}`, username: 'opencode', password, fetchImpl: this.opts.fetchImpl });
    const deadline = Date.now() + (this.opts.healthTimeoutMs ?? 30_000);
    while (Date.now() < deadline) {
      if (this.child !== child) break;
      if (await client.healthy()) {
        this.clientRef = client;
        this.opts.log?.info(`Servidor de OpenCode listo en 127.0.0.1:${port}`);
        return client;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    killTree(child.pid);
    const detail = stderr.replace(/\s+/g, ' ').trim().slice(0, 200);
    throw new Error(`El servidor de OpenCode no arrancó en ${Math.round((this.opts.healthTimeoutMs ?? 30_000) / 1000)} s${detail ? `: ${detail}` : ''}`);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    const child = this.child;
    this.child = null;
    if (!child || child.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 3000);
      child.once('exit', () => (clearTimeout(t), resolve()));
      killTree(child.pid);
    });
  }
}
