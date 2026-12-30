/**
 * Preajuste `antigravity`: usa la app de escritorio de Antigravity (cuenta de Google) por su orden `agentapi`.
 *
 * - `language_server.exe agentapi new-conversation --model=<m> --title=<t> <prompt>` crea la conversación y devuelve su id.
 *   Necesita la app abierta: la dirección y el token del "hub" se leen de `%USERPROFILE%\.gemini\antigravity\daemon\hub_<puerto>.json`.
 * - La respuesta no se imprime: queda en `%USERPROFILE%\.gemini\antigravity\conversations\<id>.db` (SQLite, tabla `steps`).
 *   Se lee en solo lectura y se decodifica el protobuf del paso `PLANNER_RESPONSE`.
 *
 * Riesgo aceptado: agentapi no permite restringir herramientas (la conversación queda con `commandExecutionPolicy: eager`).
 * Solo se le pide por escrito que no ejecute comandos ni edite archivos.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { JobKind } from './config';
import { joinPrompt } from './presets';
import { RunOptions, RunResult } from './runner';

/** Límite de la línea de comandos de Windows (32 767) con margen: el prompt va como argumento. */
export const ANTIGRAVITY_MAX_PROMPT = 30_000;
export const ANTIGRAVITY_POLL_MS = 1_500;

/** Valores de los enums de Antigravity (CortexStepType / CortexStepStatus), leídos del descriptor protobuf de la app 2.43. */
export const STEP_TYPE = { USER_INPUT: 14, PLANNER_RESPONSE: 15, ERROR_MESSAGE: 17 } as const;
export const STEP_STATUS = {
  UNSPECIFIED: 0, PENDING: 1, RUNNING: 2, DONE: 3, INVALID: 4, CLEARED: 5, CANCELED: 6, ERROR: 7, GENERATING: 8, WAITING: 9,
  QUEUED: 11, INTERRUPTED: 12, HALTED: 13,
} as const;
const IN_PROGRESS = new Set<number>([STEP_STATUS.UNSPECIFIED, STEP_STATUS.PENDING, STEP_STATUS.RUNNING, STEP_STATUS.GENERATING, STEP_STATUS.WAITING, STEP_STATUS.QUEUED]);
const FAILED = new Set<number>([STEP_STATUS.CANCELED, STEP_STATUS.ERROR, STEP_STATUS.INTERRUPTED, STEP_STATUS.HALTED]);
/** Campo de CortexStep con el PlannerResponse, y dentro de él `response` (1) y `modified_response` (8). */
const PLANNER_FIELD = 20;
const RESPONSE_FIELD = 1;
const MODIFIED_RESPONSE_FIELD = 8;

// ───────────── Hub (app abierta) ─────────────

export interface AntigravityHub {
  pid: number;
  httpPort: number;
  csrfToken: string;
}

const defaultAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

export const antigravityHome = (env: NodeJS.ProcessEnv) => join(env.USERPROFILE || env.HOME || homedir(), '.gemini', 'antigravity');

export const NOT_OPEN = 'Abre Antigravity en este PC: el worker usa la app abierta (no se encontró una sesión activa).';

/** El hub vivo: el de proceso existente; si hay varios, el archivo más reciente. Lanza un error en español si no hay. */
export function findLiveHub(home: string, isAlive: (pid: number) => boolean = defaultAlive): AntigravityHub {
  const dir = join(home, 'daemon');
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => /^hub_\d+\.json$/.test(f));
  } catch {
    throw new Error(NOT_OPEN);
  }
  const hubs: { hub: AntigravityHub; mtime: number }[] = [];
  for (const f of files) {
    try {
      const j = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      const pid = Number(j.pid);
      const httpPort = Number(j.httpPort);
      if (!Number.isInteger(pid) || !Number.isInteger(httpPort) || httpPort <= 0 || typeof j.csrfToken !== 'string' || !j.csrfToken) continue;
      if (!isAlive(pid)) continue;
      hubs.push({ hub: { pid, httpPort, csrfToken: j.csrfToken }, mtime: statSync(join(dir, f)).mtimeMs });
    } catch {
      /* archivo ilegible: se ignora */
    }
  }
  hubs.sort((a, b) => b.mtime - a.mtime);
  if (!hubs.length) throw new Error(NOT_OPEN);
  return hubs[0].hub;
}

// ───────────── Prompt ─────────────

export function antigravityPrompt(kind: JobKind, system: string, user: string): string {
  const tools =
    kind === 'busqueda'
      ? 'Solo puedes usar la búsqueda web y leer páginas web.'
      : 'No uses ninguna herramienta.';
  const preface =
    'Trabajas para el CRM del colectivo. No ejecutes comandos, no crees ni edites archivos, no abras el navegador ni otras ' +
    `aplicaciones. ${tools} Responde únicamente con el objeto JSON que se pide, sin texto antes ni después.`;
  return `${preface}\n\n${joinPrompt(system, user)}`;
}

export const antigravityTitle = (kind: JobKind) => (kind === 'mensaje' ? 'CRM · mensaje' : 'CRM · búsqueda');

// ───────────── Protobuf (formato de cable, genérico) ─────────────

export type ProtoField = { field: number; wire: 0; value: bigint } | { field: number; wire: 2; bytes: Uint8Array } | { field: number; wire: 1 | 5 };

function readVarint(buf: Uint8Array, pos: number): [bigint, number] {
  let result = 0n;
  let shift = 0n;
  for (let i = 0; i < 10; i++) {
    if (pos >= buf.length) throw new Error('protobuf truncado');
    const b = buf[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if (!(b & 0x80)) return [result, pos];
    shift += 7n;
  }
  throw new Error('varint inválido');
}

/** Decodifica un mensaje protobuf en sus campos de primer nivel. Lanza si los bytes no son un mensaje válido. */
export function decodeProto(buf: Uint8Array): ProtoField[] {
  const out: ProtoField[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const [key, p] = readVarint(buf, pos);
    pos = p;
    const field = Number(key >> 3n);
    const wire = Number(key & 7n);
    if (field <= 0) throw new Error('campo inválido');
    if (wire === 0) {
      const [value, q] = readVarint(buf, pos);
      pos = q;
      out.push({ field, wire, value });
    } else if (wire === 2) {
      const [len, q] = readVarint(buf, pos);
      const end = q + Number(len);
      if (end > buf.length) throw new Error('protobuf truncado');
      out.push({ field, wire, bytes: buf.subarray(q, end) });
      pos = end;
    } else if (wire === 1 || wire === 5) {
      pos += wire === 1 ? 8 : 4;
      if (pos > buf.length) throw new Error('protobuf truncado');
      out.push({ field, wire });
    } else {
      throw new Error(`tipo de cable ${wire} no soportado`);
    }
  }
  return out;
}

const lastBytes = (fields: ProtoField[], n: number) => {
  const hits = fields.filter((f): f is Extract<ProtoField, { wire: 2 }> => f.field === n && f.wire === 2);
  return hits.length ? hits[hits.length - 1].bytes : null;
};

/** Texto de un paso PLANNER_RESPONSE: `modified_response` si no está vacío, si no `response`. null si no hay. */
export function plannerText(stepPayload: Uint8Array): string | null {
  try {
    const planner = lastBytes(decodeProto(stepPayload), PLANNER_FIELD);
    if (!planner) return null;
    const fields = decodeProto(planner);
    const text = (n: number) => {
      const b = lastBytes(fields, n);
      return b ? Buffer.from(b).toString('utf8') : '';
    };
    const t = text(MODIFIED_RESPONSE_FIELD).trim() ? text(MODIFIED_RESPONSE_FIELD) : text(RESPONSE_FIELD);
    return t.trim() ? t : null;
  } catch {
    return null;
  }
}

// ───────────── Conversación (SQLite) ─────────────

export interface StepRow {
  idx: number;
  step_type: number;
  status: number;
  step_payload: Uint8Array | null;
}

export type ConversationState =
  | { state: 'pendiente'; waiting: boolean }
  | { state: 'lista'; text: string; steps: number }
  | { state: 'error'; error: string };

/** Estado de la conversación a partir de sus pasos (sin estado: el que llama exige que se repita en dos sondeos). */
export function conversationState(steps: StepRow[]): ConversationState {
  if (!steps.length) return { state: 'pendiente', waiting: false };
  const sorted = [...steps].sort((a, b) => a.idx - b.idx);
  const waiting = sorted.some((s) => s.status === STEP_STATUS.WAITING);
  if (sorted.some((s) => IN_PROGRESS.has(s.status))) return { state: 'pendiente', waiting };
  const last = sorted[sorted.length - 1];
  if (last.step_type === STEP_TYPE.ERROR_MESSAGE) return { state: 'error', error: 'Antigravity respondió con un error' };
  if (FAILED.has(last.status)) return { state: 'error', error: 'Antigravity canceló o interrumpió la respuesta' };
  if (last.step_type === STEP_TYPE.PLANNER_RESPONSE && last.status === STEP_STATUS.DONE) {
    const text = last.step_payload ? plannerText(last.step_payload) : null;
    if (text) return { state: 'lista', text, steps: sorted.length };
  }
  return { state: 'pendiente', waiting: false };
}

type DatabaseSyncCtor = new (path: string, opts: { readOnly: boolean }) => {
  prepare(sql: string): { all(): unknown[] };
  close(): void;
};

let sqliteCtor: DatabaseSyncCtor | null | undefined;
function loadSqlite(): DatabaseSyncCtor | null {
  if (sqliteCtor !== undefined) return sqliteCtor;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    sqliteCtor = (require('node:sqlite') as { DatabaseSync: DatabaseSyncCtor }).DatabaseSync;
  } catch {
    sqliteCtor = null;
  }
  return sqliteCtor;
}

export const NEEDS_NODE = 'El preajuste antigravity necesita Node 22.5 o superior (node:sqlite) para leer la respuesta.';

/** Lee los pasos de la conversación en solo lectura. null = el archivo aún no existe o está ocupado. */
export function readSteps(dbPath: string): StepRow[] | null {
  const Ctor = loadSqlite();
  if (!Ctor) throw new Error(NEEDS_NODE);
  if (!existsSync(dbPath)) return null;
  let db: InstanceType<DatabaseSyncCtor> | null = null;
  try {
    db = new Ctor(dbPath, { readOnly: true });
    return db.prepare('select idx, step_type, status, step_payload from steps order by idx').all() as StepRow[];
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      /* nada */
    }
  }
}

// ───────────── Ejecución ─────────────

export interface RunAntigravityOptions {
  /** language_server.exe (o el comando resuelto). */
  file: string;
  prefixArgs: string[];
  kind: JobKind;
  system: string;
  user: string;
  model: string;
  timeoutMs: number;
  /** Entorno del hijo (ya filtrado); se le agregan la dirección y el token del hub. */
  env: NodeJS.ProcessEnv;
  /** Carpeta `.gemini/antigravity`. */
  home: string;
  run: (opts: RunOptions) => Promise<RunResult>;
  signal?: AbortSignal;
  pollMs?: number;
  findHub?: (home: string) => AntigravityHub;
  readSteps?: (dbPath: string) => StepRow[] | null;
  now?: () => number;
}

export type AntigravityRun = { ok: true; text: string } | { ok: false; error: string; aborted?: boolean; secrets: string[] };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Id de conversación en la salida de `agentapi new-conversation`. */
export function parseNewConversation(stdout: string): string | null {
  try {
    const id = JSON.parse(stdout)?.response?.newConversation?.conversationId;
    return typeof id === 'string' && UUID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });

export async function runAntigravity(o: RunAntigravityOptions): Promise<AntigravityRun> {
  const now = o.now ?? Date.now;
  const started = now();
  const fail = (error: string, secrets: string[] = [], aborted = false): AntigravityRun => ({ ok: false, error, aborted, secrets });

  const prompt = antigravityPrompt(o.kind, o.system, o.user);
  if (prompt.length > ANTIGRAVITY_MAX_PROMPT) {
    return fail(`El prompt (${prompt.length} caracteres) supera el límite de ${ANTIGRAVITY_MAX_PROMPT} de Antigravity en Windows`);
  }
  let hub: AntigravityHub;
  try {
    hub = (o.findHub ?? findLiveHub)(o.home);
  } catch (e) {
    return fail((e as Error).message);
  }
  const secrets = [hub.csrfToken];
  const env = { ...o.env, ANTIGRAVITY_LS_ADDRESS: `127.0.0.1:${hub.httpPort}`, ANTIGRAVITY_CSRF_TOKEN: hub.csrfToken };
  const res = await o.run({
    file: o.file,
    args: [...o.prefixArgs, 'agentapi', 'new-conversation', `--model=${o.model}`, `--title=${antigravityTitle(o.kind)}`, prompt],
    stdin: '',
    env,
    timeoutMs: Math.min(60_000, o.timeoutMs),
    signal: o.signal,
  });
  if (res.aborted) return fail('Worker detenido', secrets, true);
  if (res.spawnError) return fail(`No se pudo iniciar Antigravity (${res.spawnError})`, secrets);
  if (res.timedOut) return fail('Antigravity no creó la conversación a tiempo', secrets);
  if (res.code !== 0) return fail(`Antigravity terminó con error (código ${res.code}): ${res.stderr || res.stdout}`, secrets);
  const id = parseNewConversation(res.stdout);
  if (!id) return fail('Antigravity no devolvió el id de la conversación', secrets);

  const dbPath = join(o.home, 'conversations', `${id}.db`);
  const read = o.readSteps ?? readSteps;
  let previous: string | null = null;
  let waiting = false;
  while (now() - started < o.timeoutMs) {
    if (o.signal?.aborted) return fail('Worker detenido', secrets, true);
    let steps: StepRow[] | null;
    try {
      steps = read(dbPath);
    } catch (e) {
      return fail((e as Error).message, secrets);
    }
    const st = steps ? conversationState(steps) : ({ state: 'pendiente', waiting: false } as const);
    if (st.state === 'error') return fail(st.error, secrets);
    if (st.state === 'lista') {
      // Terminada = el mismo último paso y el mismo texto en dos sondeos seguidos.
      const key = `${st.steps}\u0000${st.text}`;
      if (key === previous) return { ok: true, text: st.text };
      previous = key;
    } else {
      previous = null;
      waiting = st.waiting;
    }
    await sleep(o.pollMs ?? ANTIGRAVITY_POLL_MS, o.signal);
  }
  if (o.signal?.aborted) return fail('Worker detenido', secrets, true);
  const secs = Math.round(o.timeoutMs / 1000);
  return fail(
    waiting
      ? `Antigravity quedó esperando una aprobación en la app (más de ${secs} s)`
      : `Antigravity tardó más de ${secs} s`,
    secrets,
  );
}
