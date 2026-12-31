import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { toHttpError, unwrap } from '../../common/db';
import { CONTACT_CHANNELS, ContactChannel, MESSAGE_LANGUAGES, MessageLanguage, OUTREACH_STEPS, OutreachStep } from '../../common/enums';
import { InjectSupabase } from '../../supabase/supabase.module';
import { NotificationsService } from '../../notifications/notifications.service';
import { PreferencesService } from '../../preferences/preferences.service';
import { SEARCH_DAILY_LIMIT } from '../../prospecting/search/search.constants';
import { countSearchesToday, loadExistingAccounts } from '../../prospecting/search/search.data';
import { SEARCH_DEFAULT_RESULTS } from '../../prospecting/search/search.dto';
import { extractRawCandidates, postProcessCandidates } from '../../prospecting/search/search.postprocess';
import { ANTHROPIC_CLIENT } from '../ai.constants';
import { finalizeMessage, parseMessageObject } from '../message.postprocess';
import {
  AI_ENGINE,
  AI_JOB_MESSAGES,
  AiEngine,
  AiJobKind,
  AiJobStatus,
  EnqueuedJob,
  PENDING_TIMEOUT_MS,
  RUNNING_TIMEOUT_MS,
  WORKER_ONLINE_MS,
} from './ai-engine';

export interface AiJobInput {
  system: string;
  user: string;
  meta: Record<string, unknown>;
}

interface AiJobRow {
  id: string;
  kind: AiJobKind;
  status: AiJobStatus;
  member_id: string | null;
  input: AiJobInput | null;
  result: unknown;
  error: string | null;
  worker_id: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface AiJobView {
  id: string;
  kind: AiJobKind;
  status: AiJobStatus;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  result: unknown;
}

export interface AiWorkerView {
  id: string;
  engine: string;
  host: string | null;
  last_seen_at: string;
}

export interface AiEngineStatus {
  engine: AiEngine;
  online: boolean;
  workers: AiWorkerView[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOB_COLUMNS = 'id, kind, status, member_id, input, result, error, worker_id, created_at, started_at, finished_at';

const pickEnum = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

/** Cola de trabajos de IA para el motor `cli` (tabla `ai_jobs`; el worker local los ejecuta). */
@Injectable()
export class AiJobsService {
  private readonly logger = new Logger('AiJobs');

  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    @Inject(AI_ENGINE) private readonly engine: AiEngine,
    @Inject(ANTHROPIC_CLIENT) private readonly client: Anthropic | null,
    private readonly notifications: NotificationsService,
    private readonly preferences: PreferencesService,
  ) {}

  async enqueue(kind: AiJobKind, memberId: string | undefined, authUserId: string | undefined, input: AiJobInput): Promise<EnqueuedJob> {
    const engine = await this.preferredEngine(kind, authUserId);
    const row = unwrap<{ id: string }>(
      await this.db
        .from('ai_jobs')
        .insert({
          kind,
          status: 'pendiente',
          member_id: memberId ?? null,
          input: { ...input, meta: { ...input.meta, auth_user_id: authUserId ?? null, ...(engine ? { engine } : {}) } },
        })
        .select('id')
        .single(),
    );
    return { job_id: row.id, status: 'pendiente', engine: 'cli' };
  }

  /** Estado de un trabajo (solo su creador). Marca vencidos y posprocesa el resultado al leer. */
  async get(id: string, memberId: string | undefined, authUserId: string | undefined, now = new Date()): Promise<AiJobView> {
    if (!UUID_RE.test(id)) throw new NotFoundException(AI_JOB_MESSAGES.notFound);
    const job = unwrap<AiJobRow | null>(await this.db.from('ai_jobs').select(JOB_COLUMNS).eq('id', id).maybeSingle());
    if (!job || !this.isOwner(job, memberId, authUserId)) throw new NotFoundException(AI_JOB_MESSAGES.notFound);

    const age = (iso: string | null) => (iso ? now.getTime() - new Date(iso).getTime() : 0);
    if (job.status === 'pendiente' && age(job.created_at) > PENDING_TIMEOUT_MS) {
      return this.notified(job, await this.finish(job, 'vencido', AI_JOB_MESSAGES.expired, now));
    }
    if (job.status === 'en_proceso' && age(job.started_at ?? job.created_at) > RUNNING_TIMEOUT_MS) {
      return this.notified(job, await this.finish(job, 'vencido', AI_JOB_MESSAGES.expired, now));
    }
    if (job.status !== 'listo') return this.notified(job, job);

    const processed = job.kind === 'mensaje' ? await this.processMessage(job) : await this.processSearch(job, memberId, now);
    if (processed === null) {
      this.logger.warn(`ai_jobs ${job.id}: resultado del CLI ilegible`);
      return this.notified(job, await this.finish(job, 'error', AI_JOB_MESSAGES.unreadable, now, false));
    }
    await this.notifyFinished(job, job);
    return { ...this.view(job), result: processed };
  }

  /** Vista del trabajo; si quedó terminado, avisa a su creador una sola vez (`job:<id>`). */
  private async notified(original: AiJobRow, job: AiJobRow): Promise<AiJobView> {
    await this.notifyFinished(original, job);
    return this.view(job);
  }

  private async notifyFinished(original: AiJobRow, job: AiJobRow) {
    if (!['listo', 'error', 'vencido'].includes(job.status)) return;
    await this.notifications.notifyJob(job.member_id ?? original.member_id, {
      id: job.id,
      kind: job.kind,
      status: job.status,
      error: job.error ?? null,
      input: job.input ?? original.input,
    });
  }

  async engineStatus(now = new Date()): Promise<AiEngineStatus> {
    const res = await this.db.from('ai_workers').select('id, engine, host, last_seen_at').order('last_seen_at', { ascending: false });
    // Con motor `api` la tabla no es necesaria; con `cli`, sin poder leerla no se sabe si hay worker en línea.
    if (res.error && this.engine === 'cli') throw toHttpError(res.error);
    const workers = res.error ? [] : ((res.data as AiWorkerView[] | null) ?? []);
    if (this.engine === 'api') return { engine: 'api', online: !!this.client, workers };
    const online = workers.some((w) => now.getTime() - new Date(w.last_seen_at).getTime() < WORKER_ONLINE_MS);
    return { engine: 'cli', online, workers };
  }

  // ───────────── Interno ─────────────

  /** Motor elegido por el integrante para este tipo de trabajo (null = automático). Si no se puede leer, se encola sin él. */
  private async preferredEngine(kind: AiJobKind, authUserId: string | undefined): Promise<string | null> {
    if (!authUserId) return null;
    try {
      const prefs = await this.preferences.getAiEngines(authUserId);
      return prefs[kind] === 'auto' ? null : prefs[kind];
    } catch {
      this.logger.warn(`No se pudo leer la preferencia de motor (${kind}); se encola en automático`);
      return null;
    }
  }

  private isOwner(job: AiJobRow, memberId: string | undefined, authUserId: string | undefined): boolean {
    if (job.member_id) return job.member_id === memberId;
    const owner = (job.input?.meta as { auth_user_id?: unknown } | undefined)?.auth_user_id;
    return !memberId && !!authUserId && owner === authUserId;
  }

  private view(job: AiJobRow): AiJobView {
    return {
      id: job.id,
      kind: job.kind,
      status: job.status,
      created_at: job.created_at,
      started_at: job.started_at ?? null,
      finished_at: job.finished_at ?? null,
      error: job.error ?? null,
      result: null,
    };
  }

  /** Cierra el trabajo solo si sigue en el estado leído (no pisa lo que el worker acabe de guardar). */
  private async finish(job: AiJobRow, status: 'vencido' | 'error', error: string, now: Date, setFinished = true): Promise<AiJobRow> {
    const patch: Partial<AiJobRow> = { status, error };
    if (setFinished || !job.finished_at) patch.finished_at = now.toISOString();
    const res = await this.db.from('ai_jobs').update(patch).eq('id', job.id).eq('status', job.status).select(JOB_COLUMNS);
    const rows = unwrap<AiJobRow[] | null>(res) ?? [];
    if (rows[0]) return rows[0];
    // Otro proceso lo cambió entre la lectura y la escritura: se devuelve lo que hay ahora.
    const fresh = unwrap<AiJobRow | null>(await this.db.from('ai_jobs').select(JOB_COLUMNS).eq('id', job.id).maybeSingle());
    return fresh ?? { ...job, ...patch };
  }

  private async modelName(job: AiJobRow): Promise<string> {
    if (!job.worker_id) return 'cli';
    try {
      const res = await this.db.from('ai_workers').select('engine').eq('id', job.worker_id).maybeSingle();
      const engine = (res.data as { engine?: unknown } | null)?.engine;
      return typeof engine === 'string' && engine.trim() ? engine.trim() : 'cli';
    } catch {
      return 'cli';
    }
  }

  private async processMessage(job: AiJobRow) {
    const parsed = parseMessageObject(job.result);
    if (!parsed) return null;
    const meta = job.input?.meta ?? {};
    return finalizeMessage(parsed, {
      channel: pickEnum<ContactChannel>(meta.channel, CONTACT_CHANNELS, 'correo'),
      language: pickEnum<MessageLanguage>(meta.language, MESSAGE_LANGUAGES, 'es'),
      step: pickEnum<OutreachStep>(meta.step, OUTREACH_STEPS, 'primer_contacto'),
      model: await this.modelName(job),
    });
  }

  private async processSearch(job: AiJobRow, memberId: string | undefined, now: Date) {
    const raw = extractRawCandidates(job.result);
    if (!raw) return null;
    const meta = job.input?.meta ?? {};
    const max = typeof meta.max_results === 'number' && Number.isInteger(meta.max_results) ? meta.max_results : SEARCH_DEFAULT_RESULTS;
    const filters = (meta.filters ?? {}) as { kind?: unknown };
    const kind = filters.kind === 'empresa' || filters.kind === 'proyecto_abierto' ? filters.kind : null;
    const candidates = postProcessCandidates(raw, { maxResults: max, kind, existing: await loadExistingAccounts(this.db) });
    const used = memberId ? await countSearchesToday(this.db, memberId, now) : SEARCH_DAILY_LIMIT;
    return {
      query: typeof meta.query === 'string' ? meta.query : '',
      model: await this.modelName(job),
      // El CLI no informa cuántas búsquedas web hizo.
      searches_used: 0,
      remaining_today: Math.max(0, SEARCH_DAILY_LIMIT - used),
      candidates,
    };
  }
}
