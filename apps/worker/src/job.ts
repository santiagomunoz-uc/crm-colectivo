/** Ejecuta un trabajo de `ai_jobs` con el CLI y devuelve lo que hay que guardar. */
import { buildChildEnv } from './child-env';
import { isHttpPreset, JobKind, WorkerConfig } from './config';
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

export type JobOutcome = { status: 'listo'; result: Record<string, unknown> } | { status: 'error'; error: string };

export interface JobDeps {
  config: WorkerConfig;
  /** Entorno original del proceso (antes de cargar los .env). */
  sourceEnv: NodeJS.ProcessEnv;
  /** Resuelve el ejecutable (inyectable en pruebas). */
  resolve: (command: string) => ResolvedCommand;
  run?: (opts: RunOptions) => Promise<RunResult>;
  /** Preajustes HTTP de OpenCode: cliente del servidor (espera a que esté listo). */
  opencode?: () => Promise<OpencodeClient>;
  runOpencode?: (opts: RunOpencodeOptions) => Promise<OpencodeRun>;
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

export async function executeJob(job: ClaimedJob, deps: JobDeps): Promise<JobOutcome> {
  const system = job.input?.system;
  const user = job.input?.user;
  if (typeof system !== 'string' || typeof user !== 'string' || !user.trim()) {
    return { status: 'error', error: 'Trabajo sin prompt' };
  }
  if (job.kind !== 'mensaje' && job.kind !== 'busqueda') return { status: 'error', error: 'Tipo de trabajo desconocido' };

  const secrets = [deps.config.supabaseKey, deps.config.supabaseUrl, deps.config.opencodePassword ?? ''];
  if (isHttpPreset(deps.config.cli)) {
    if (!deps.opencode) return { status: 'error', error: 'Servidor de OpenCode no configurado' };
    let client: OpencodeClient;
    try {
      client = await deps.opencode();
    } catch (e) {
      return { status: 'error', error: sanitize((e as Error).message, secrets) };
    }
    const out = await (deps.runOpencode ?? runOpencode)({
      client,
      kind: job.kind,
      system,
      user,
      timeoutMs: deps.config.timeouts[job.kind],
      model: deps.config.opencodeModel,
      signal: deps.signal,
    });
    if (!out.ok) return { status: 'error', error: sanitize(out.error, secrets) };
    const parsed = parseCliOutput(out.text);
    return parsed.ok ? { status: 'listo', result: parsed.value } : { status: 'error', error: parsed.error };
  }

  const inv = buildInvocation(deps.config, job.kind, system, user);
  let cmd: ResolvedCommand;
  try {
    cmd = deps.resolve(inv.command);
  } catch (e) {
    return { status: 'error', error: sanitize((e as Error).message) };
  }
  const timeoutMs = deps.config.timeouts[job.kind];
  const res = await (deps.run ?? runCli)({
    file: cmd.file,
    args: [...cmd.prefixArgs, ...inv.args],
    stdin: inv.stdin,
    env: buildChildEnv(deps.sourceEnv, deps.config),
    timeoutMs,
    files: inv.files,
    maxBytes: MAX_OUTPUT_BYTES,
    signal: deps.signal,
  });

  if (res.aborted) return { status: 'error', error: 'Worker detenido' };
  if (res.spawnError) {
    return {
      status: 'error',
      error: res.spawnError === 'ENOENT' ? `No se encontró el CLI de IA (${deps.config.cli}); revisa la instalación` : `No se pudo iniciar el CLI de IA (${res.spawnError})`,
    };
  }
  if (res.timedOut) return { status: 'error', error: `El CLI de IA tardó más de ${Math.round(timeoutMs / 1000)} s` };
  if (res.truncated) return { status: 'error', error: 'La salida del CLI de IA superó 2 MB' };
  if (res.code !== 0) {
    const detail = sanitize(res.stderr || res.stdout, secrets, 200);
    return { status: 'error', error: sanitize(`El CLI de IA terminó con error (código ${res.code})${detail ? `: ${detail}` : ''}`, secrets) };
  }
  const parsed = parseCliOutput(res.stdout);
  return parsed.ok ? { status: 'listo', result: parsed.value } : { status: 'error', error: parsed.error };
}
