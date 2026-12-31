/** Ejecuta un trabajo de `ai_jobs` con el CLI y devuelve lo que hay que guardar. */
import { AntigravityHub, antigravityHome, runAntigravity, StepRow } from './antigravity';
import { buildChildEnv } from './child-env';
import { backupConfig, CliPreset, isHttpPreset, JOB_BUDGET_MS, JobKind, WorkerConfig } from './config';
import { applyPreference, attemptTimeout, Engine } from './engines';
import { parseCliOutput } from './extract';
import { OpencodeClient, OpencodeRun, runOpencode, RunOpencodeOptions } from './opencode';
import { buildInvocation } from './presets';
import { ResolvedCommand } from './resolve';
import { MAX_OUTPUT_BYTES, runCli, RunOptions, RunResult } from './runner';

export interface ClaimedJob {
  id: string;
  kind: JobKind;
  input: { system?: unknown; user?: unknown; meta?: unknown } | null;
}

/** `engine` = preajuste que produjo el resultado (el principal o el de respaldo). Solo para el log: no se guarda en la base. */
export type JobOutcome =
  | { status: 'listo'; result: Record<string, unknown>; engine?: string }
  | { status: 'error'; error: string; engine?: string };

export interface JobDeps {
  config: WorkerConfig;
  /** Entorno original del proceso (antes de cargar los .env). */
  sourceEnv: NodeJS.ProcessEnv;
  /** Resuelve el ejecutable (inyectable en pruebas). */
  resolve: (command: string) => ResolvedCommand;
  /** Resuelve el CLI de respaldo (`AI_CLI_RESPALDO`); sin él no hay respaldo aunque esté configurado. */
  resolveBackup?: ((command: string) => ResolvedCommand) | null;
  run?: (opts: RunOptions) => Promise<RunResult>;
  /** Preajustes HTTP de OpenCode: cliente del servidor (espera a que esté listo). */
  opencode?: () => Promise<OpencodeClient>;
  runOpencode?: (opts: RunOpencodeOptions) => Promise<OpencodeRun>;
  /** Modo automático: motores a probar, en orden, para cada tipo de trabajo. Sin esto: principal y respaldo. */
  chain?: (kind: JobKind) => Engine[];
  /** Modo automático: todos los motores detectados en el PC (para la preferencia del usuario). */
  detected?: Engine[];
  log?: { info(msg: string): void };
  /** Solo pruebas: reloj y tiempo total por tipo de trabajo. */
  now?: () => number;
  budgetMs?: Partial<Record<JobKind, number>>;
  /** Solo pruebas: sondeo y lectura de la conversación de Antigravity. */
  antigravityPollMs?: number;
  antigravityReadSteps?: (dbPath: string) => StepRow[] | null;
  antigravityFindHub?: (home: string) => AntigravityHub;
  signal?: AbortSignal;
}

const SECRET_PATTERNS = [/sk-[A-Za-z0-9_-]{8,}/g, /eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, /(api[_-]?key|token|secret|password)\s*[:=]\s*\S+/gi];

/** Recorta y limpia texto del CLI para guardarlo como error (máx. 300 caracteres, sin secretos). */
export function sanitize(text: string, secrets: string[] = [], max = 300): string {
  let t = text;
  for (const s of secrets.filter((x) => x && x.length >= 6)) t = t.split(s).join('[oculto]');
  for (const re of SECRET_PATTERNS) t = t.replace(re, '[oculto]');
  t = t.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export const STOPPED = 'Worker detenido';

/** Motores de un trabajo: los del modo automático (`chain`) o el principal y su respaldo. */
export function defaultChain(deps: JobDeps): Engine[] {
  const { config } = deps;
  if (config.cli === 'auto') return [];
  const chain: Engine[] = [{ preset: config.cli, config, resolve: deps.resolve, opencode: deps.opencode, target: '' }];
  const backup = backupConfig(config);
  if (backup && deps.resolveBackup) chain.push({ preset: backup.cli as CliPreset, config: backup, resolve: deps.resolveBackup, target: '' });
  return chain;
}

const metaEngine = (job: ClaimedJob): unknown => {
  const meta = job.input?.meta;
  return meta && typeof meta === 'object' ? (meta as { engine?: unknown }).engine : undefined;
};

/** Menos de esto restante: no se empieza otro intento. */
export const MIN_ATTEMPT_MS = 5_000;

export async function executeJob(job: ClaimedJob, deps: JobDeps): Promise<JobOutcome> {
  const system = job.input?.system;
  const user = job.input?.user;
  const engine = deps.config.cli;
  if (typeof system !== 'string' || typeof user !== 'string' || !user.trim()) {
    return { status: 'error', error: 'Trabajo sin prompt', engine };
  }
  if (job.kind !== 'mensaje' && job.kind !== 'busqueda') return { status: 'error', error: 'Tipo de trabajo desconocido', engine };
  const kind = job.kind;

  let chain = deps.chain ? deps.chain(kind) : defaultChain(deps);
  // Preferencia del integrante (`meta.engine`): solo en modo automático; con un AI_CLI fijo se ignora.
  if (deps.config.cli === 'auto' && deps.chain) {
    const pref = applyPreference(chain, deps.detected ?? chain, metaEngine(job));
    chain = pref.chain;
    if (pref.note) deps.log?.info(`Trabajo ${job.id} (${kind}): ${pref.note}`);
  }
  if (!chain.length) return { status: 'error', error: 'No hay ningún motor de IA disponible en este PC', engine };

  const now = deps.now ?? Date.now;
  const started = now();
  const budget = deps.budgetMs?.[kind] ?? JOB_BUDGET_MS[kind];
  const failures: { engine: string; error: string }[] = [];
  for (const e of chain) {
    if (deps.signal?.aborted) return { status: 'error', error: STOPPED, engine: e.preset };
    const remaining = budget - (now() - started);
    if (remaining < MIN_ATTEMPT_MS) break;
    const timeout = attemptTimeout(e, kind, remaining);
    const config = { ...e.config, timeouts: { ...e.config.timeouts, [kind]: timeout } };
    const out = await runWith(config, e.resolve, kind, system, user, { ...deps, opencode: e.opencode ?? deps.opencode });
    if (out.status === 'listo' || out.error === STOPPED || deps.signal?.aborted) return out;
    failures.push({ engine: e.preset, error: out.error });
  }
  if (!failures.length) return { status: 'error', error: 'Se acabó el tiempo del trabajo antes de probar un motor', engine };
  const last = failures[failures.length - 1].engine;
  if (failures.length === 1) return { status: 'error', error: failures[0].error, engine: last };
  const secrets = [deps.config.supabaseKey, deps.config.supabaseUrl, deps.config.opencodePassword ?? ''];
  // Cada parte recortada para que el resumen quepa en 300 caracteres.
  const each = Math.max(40, Math.floor(280 / failures.length) - failures[0].engine.length - 4);
  const summary = failures.map((f) => `${f.engine}: ${sanitize(f.error, secrets, each)}`).join(' · ');
  return { status: 'error', error: sanitize(summary, secrets), engine: last };
}

/** Ejecuta el trabajo con un preajuste concreto (principal o respaldo). */
export async function runWith(
  config: WorkerConfig,
  resolve: (command: string) => ResolvedCommand,
  kind: JobKind,
  system: string,
  user: string,
  deps: JobDeps,
): Promise<JobOutcome & { engine: string }> {
  const engine = config.cli;
  const err = (error: string) => ({ status: 'error' as const, error, engine });
  const secrets = [config.supabaseKey, config.supabaseUrl, config.opencodePassword ?? ''];

  if (isHttpPreset(config.cli)) {
    if (!deps.opencode) return err('Servidor de OpenCode no configurado');
    let client: OpencodeClient;
    try {
      client = await deps.opencode();
    } catch (e) {
      return err(sanitize((e as Error).message, secrets));
    }
    const out = await (deps.runOpencode ?? runOpencode)({
      client,
      kind,
      system,
      user,
      timeoutMs: config.timeouts[kind],
      model: config.opencodeModel,
      signal: deps.signal,
    });
    if (deps.signal?.aborted) return err(STOPPED);
    if (!out.ok) return err(sanitize(out.error, secrets));
    const parsed = parseCliOutput(out.text);
    return parsed.ok ? { status: 'listo', result: parsed.value, engine } : err(parsed.error);
  }

  if (config.cli === 'antigravity') {
    let exe: ResolvedCommand;
    try {
      exe = resolve('antigravity');
    } catch (e) {
      return err(sanitize((e as Error).message));
    }
    const out = await runAntigravity({
      file: exe.file,
      prefixArgs: exe.prefixArgs,
      kind,
      system,
      user,
      model: config.antigravityModel,
      timeoutMs: config.timeouts[kind],
      env: buildChildEnv(deps.sourceEnv, config),
      home: antigravityHome(deps.sourceEnv),
      run: deps.run ?? runCli,
      signal: deps.signal,
      pollMs: deps.antigravityPollMs,
      readSteps: deps.antigravityReadSteps,
      findHub: deps.antigravityFindHub,
    });
    if (!out.ok) return err(out.aborted ? STOPPED : sanitize(out.error, [...secrets, ...out.secrets]));
    const parsed = parseCliOutput(out.text);
    return parsed.ok ? { status: 'listo', result: parsed.value, engine } : err(parsed.error);
  }

  const inv = buildInvocation(config, kind, system, user);
  let cmd: ResolvedCommand;
  try {
    cmd = resolve(inv.command);
  } catch (e) {
    return err(sanitize((e as Error).message));
  }
  const timeoutMs = config.timeouts[kind];
  const res = await (deps.run ?? runCli)({
    file: cmd.file,
    args: [...cmd.prefixArgs, ...inv.args],
    stdin: inv.stdin,
    env: buildChildEnv(deps.sourceEnv, config),
    timeoutMs,
    files: inv.files,
    maxBytes: MAX_OUTPUT_BYTES,
    signal: deps.signal,
  });

  if (res.aborted) return err(STOPPED);
  if (res.spawnError) {
    return err(
      res.spawnError === 'ENOENT' ? `No se encontró el CLI de IA (${config.cli}); revisa la instalación` : `No se pudo iniciar el CLI de IA (${res.spawnError})`,
    );
  }
  if (res.timedOut) return err(`El CLI de IA tardó más de ${Math.round(timeoutMs / 1000)} s`);
  if (res.truncated) return err('La salida del CLI de IA superó 2 MB');
  if (res.code !== 0) {
    const detail = sanitize(res.stderr || res.stdout, secrets, 200);
    return err(sanitize(`El CLI de IA terminó con error (código ${res.code})${detail ? `: ${detail}` : ''}`, secrets));
  }
  const parsed = parseCliOutput(res.stdout);
  return parsed.ok ? { status: 'listo', result: parsed.value, engine } : err(parsed.error);
}
