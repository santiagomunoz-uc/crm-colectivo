/** Bucle del worker: latido en `ai_workers`, sondeo con `claim_ai_job`, un trabajo a la vez. */
import { hostname } from 'node:os';
import { engineName } from './config';
import { ClaimedJob, executeJob, JobDeps, JobOutcome } from './job';

/** Lo mínimo del cliente de supabase-js que usa el worker. */
export interface DbLike {
  from(table: string): any;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
}

export interface Logger {
  info(msg: string): void;
  error(msg: string): void;
}

export interface WorkerOptions extends Omit<JobDeps, 'signal'> {
  db: DbLike;
  version: string;
  log?: Logger;
  heartbeatMs?: number;
  pollMs?: number;
  execute?: (job: ClaimedJob, deps: JobDeps) => Promise<JobOutcome>;
  /** Motor que informa el latido (modo automático: los detectados, p. ej. "claude+antigravity"). */
  engineLabel?: string;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });

export class Worker {
  private readonly stopCtrl = new AbortController();
  private jobCtrl: AbortController | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private loop: Promise<void> | null = null;
  readonly log: Logger;

  constructor(private readonly opts: WorkerOptions) {
    this.log = opts.log ?? { info: (m) => console.log(m), error: (m) => console.error(m) };
  }

  get stopping(): boolean {
    return this.stopCtrl.signal.aborted;
  }

  /** Motor que se informa: el preajuste y, si hay respaldo activo, "principal+respaldo"; en automático, los detectados. */
  get engine(): string {
    return this.opts.engineLabel ?? engineName(this.opts.config, !!this.opts.resolveBackup);
  }

  async heartbeat(): Promise<void> {
    try {
      const res = await this.opts.db.from('ai_workers').upsert(
        {
          id: this.opts.config.workerId,
          engine: this.engine,
          host: hostname(),
          version: this.opts.version,
          last_seen_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      );
      if (res?.error) this.log.error(`Latido: no se pudo registrar (${res.error.code ?? 'sin código'})`);
    } catch {
      this.log.error('Latido: error de conexión');
    }
  }

  /** Toma y ejecuta un trabajo. Devuelve true si había uno. */
  async tick(): Promise<boolean> {
    const { data, error } = await this.opts.db.rpc('claim_ai_job', { p_worker: this.opts.config.workerId });
    if (error) {
      this.log.error(`claim_ai_job falló (${error.code ?? 'sin código'})`);
      return false;
    }
    const job = (Array.isArray(data) ? data[0] : data) as ClaimedJob | undefined | null;
    if (!job?.id) return false;

    this.log.info(`Trabajo ${job.id} (${job.kind}) tomado`);
    this.jobCtrl = new AbortController();
    let outcome: JobOutcome;
    try {
      outcome = await (this.opts.execute ?? executeJob)(job, { ...this.opts, log: this.log, signal: this.jobCtrl.signal });
    } catch {
      outcome = { status: 'error', error: 'Error interno del worker', engine: this.opts.config.cli };
    } finally {
      this.jobCtrl = null;
    }
    if (this.stopping && outcome.status === 'error') outcome = { status: 'error', error: 'Worker detenido', engine: outcome.engine };
    await this.save(job.id, outcome);
    const via = outcome.engine ? ` · motor ${outcome.engine}` : '';
    this.log.info(`Trabajo ${job.id} (${job.kind}): ${outcome.status}${via}${outcome.status === 'error' ? ` (${outcome.error})` : ''}`);
    return true;
  }

  private async save(id: string, outcome: JobOutcome): Promise<void> {
    const patch =
      outcome.status === 'listo'
        ? { status: 'listo', result: outcome.result, error: null, finished_at: new Date().toISOString() }
        : { status: 'error', result: null, error: outcome.error, finished_at: new Date().toISOString() };
    try {
      // Solo si sigue en proceso: si la API ya lo marcó vencido, no se pisa.
      const res = await this.opts.db.from('ai_jobs').update(patch).eq('id', id).eq('status', 'en_proceso');
      if (res?.error) this.log.error(`No se pudo guardar el trabajo ${id} (${res.error.code ?? 'sin código'})`);
    } catch {
      this.log.error(`No se pudo guardar el trabajo ${id} (conexión)`);
    }
  }

  start(): Promise<void> {
    const hb = this.opts.heartbeatMs ?? 20_000;
    const poll = this.opts.pollMs ?? 3_000;
    void this.heartbeat();
    this.heartbeatTimer = setInterval(() => void this.heartbeat(), hb);
    this.loop = (async () => {
      while (!this.stopping) {
        let had = false;
        try {
          had = await this.tick();
        } catch {
          this.log.error('Error al sondear trabajos');
        }
        if (!had) await sleep(poll, this.stopCtrl.signal);
      }
    })();
    return this.loop;
  }

  /** Deja de tomar trabajos; el que esté en curso se corta y queda en error "Worker detenido". */
  async stop(): Promise<void> {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.stopCtrl.abort();
    this.jobCtrl?.abort();
    await this.loop;
  }
}
