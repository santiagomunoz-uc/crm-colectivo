import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bogotaDate, endOfToday } from '../common/calc';
import { unwrap } from '../common/db';
import { AI_JOB_MESSAGES } from '../ai/jobs/ai-engine';
import { parseMessageObject } from '../ai/message.postprocess';
import { extractRawCandidates } from '../prospecting/search/search.postprocess';
import { InjectSupabase } from '../supabase/supabase.module';
import {
  JOB_SWEEP_WINDOW_MS,
  JobForNotification,
  NOTIFICATION_COLUMNS,
  NOTIFICATION_KINDS,
  NOTIFICATIONS_DEFAULT_LIMIT,
  NotificationView,
  NotifyInput,
} from './notifications.constants';
import { assignedBatch, assignedOne, jobNotification, namesSummary } from './notifications.texts';

const TERMINAL_JOB_STATUSES = ['listo', 'error', 'vencido'];
const CLOSED_LEAD_STATUSES = '(ganado,perdido,descartado)';
const UNIQUE_VIOLATION = '23505';

/** Mismo criterio que el posproceso de `GET /api/ai/jobs/:id`. */
function readable(job: { kind: string; result?: unknown }): boolean {
  try {
    return job.kind === 'mensaje' ? parseMessageObject(job.result) !== null : extractRawCandidates(job.result) !== null;
  } catch {
    return false;
  }
}

/**
 * Notificaciones dentro de la app (tabla `notifications`, migración 0006).
 * `notify` nunca lanza: una notificación que no se pudo guardar no debe romper la acción que la provocó.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');

  constructor(@InjectSupabase() private readonly db: SupabaseClient) {}

  // ───────────── Crear ─────────────

  /** Crea una notificación para `memberId`. Con `dedupe_key` repetida no hace nada. Devuelve la fila o null. */
  async notify(memberId: string | null | undefined, input: NotifyInput): Promise<NotificationView | null> {
    if (!memberId) return null;
    if (!(NOTIFICATION_KINDS as readonly string[]).includes(input.kind)) {
      this.logger.warn(`tipo de notificación desconocido: ${String(input.kind)}`);
      return null;
    }
    try {
      const key = input.dedupe_key?.trim() || null;
      if (key) {
        const existing = await this.db.from('notifications').select('id').eq('member_id', memberId).eq('dedupe_key', key).maybeSingle();
        if (existing.error) throw new Error(existing.error.message);
        if (existing.data) return null;
      }
      const res = await this.db
        .from('notifications')
        .insert({
          member_id: memberId,
          kind: input.kind,
          title: input.title,
          body: input.body ?? null,
          link: input.link ?? null,
          account_id: input.account_id ?? null,
          dedupe_key: key,
        })
        .select(NOTIFICATION_COLUMNS)
        .single();
      if (res.error) {
        // Dos peticiones a la vez con la misma clave: el índice único deja pasar solo una.
        if (res.error.code === UNIQUE_VIOLATION) return null;
        throw new Error(`${res.error.code ?? ''} ${res.error.message}`.trim());
      }
      return res.data as NotificationView;
    } catch (e) {
      this.logger.warn(`no se pudo crear la notificación (${input.kind}): ${(e as Error)?.message ?? e}`);
      return null;
    }
  }

  /** `asignado` para una cuenta, si el responsable es otro integrante distinto de quien actúa. Nunca lanza. */
  async notifyAssigned(account: { id: string; name: string }, ownerId: string | null | undefined, actorId: string | null | undefined) {
    if (!ownerId || ownerId === actorId) return null;
    return this.notify(ownerId, assignedOne(account, await this.memberName(actorId)));
  }

  /** Importación: una sola notificación por responsable con el conteo de lo que le asignaron. Nunca lanza. */
  async notifyImportAssignments(
    batchId: string,
    accounts: { id: string; name: string; owner_id?: string | null }[],
    actorId: string | null | undefined,
  ) {
    try {
      const byOwner = new Map<string, { id: string; name: string }[]>();
      for (const a of accounts) {
        if (!a.id || !a.owner_id || a.owner_id === actorId) continue;
        const list = byOwner.get(a.owner_id) ?? [];
        list.push({ id: a.id, name: a.name });
        byOwner.set(a.owner_id, list);
      }
      if (byOwner.size === 0) return;
      const actorName = await this.memberName(actorId);
      for (const [ownerId, list] of byOwner) await this.notify(ownerId, assignedBatch(ownerId, list, batchId, actorName));
    } catch (e) {
      this.logger.warn(`notificaciones de importación: ${(e as Error)?.message ?? e}`);
    }
  }

  /** `ia_listo` / `ia_error` de un trabajo terminado (una sola vez por trabajo). Nunca lanza. */
  async notifyJob(memberId: string | null | undefined, job: JobForNotification) {
    if (!memberId || !TERMINAL_JOB_STATUSES.includes(job.status)) return null;
    const accountId = job.kind === 'mensaje' ? job.input?.meta?.account_id : null;
    const names = typeof accountId === 'string' ? await this.accountNames([accountId]) : new Map<string, string>();
    return this.notify(memberId, jobNotification(job, typeof accountId === 'string' ? names.get(accountId) : null));
  }

  // ───────────── Leer ─────────────

  /** Notificaciones del integrante (más nuevas primero) + cuántas sin leer. Antes genera las pendientes (barrido). */
  async list(memberId: string, q: { unread?: boolean; limit?: number } = {}, now = new Date()) {
    await this.sweep(memberId, now);
    let query = this.db.from('notifications').select(NOTIFICATION_COLUMNS).eq('member_id', memberId);
    if (q.unread) query = query.is('read_at', null);
    query = query.order('created_at', { ascending: false }).limit(q.limit ?? NOTIFICATIONS_DEFAULT_LIMIT);
    const items = (unwrap(await query) ?? []) as NotificationView[];
    return { items, unread: await this.unreadCount(memberId) };
  }

  async markRead(memberId: string, id: string, now = new Date()) {
    const row = unwrap(
      await this.db.from('notifications').select(NOTIFICATION_COLUMNS).eq('id', id).eq('member_id', memberId).maybeSingle(),
    ) as NotificationView | null;
    // La de otro integrante es indistinguible de una que no existe.
    if (!row) throw new NotFoundException('Notificación no encontrada');
    if (row.read_at) return row;
    const readAt = now.toISOString();
    unwrap(await this.db.from('notifications').update({ read_at: readAt }).eq('id', id).eq('member_id', memberId));
    return { ...row, read_at: readAt };
  }

  async markAllRead(memberId: string, now = new Date()) {
    const rows = unwrap(
      await this.db
        .from('notifications')
        .update({ read_at: now.toISOString() })
        .eq('member_id', memberId)
        .is('read_at', null)
        .select('id'),
    ) as { id: string }[] | null;
    return { updated: rows?.length ?? 0, unread: 0 };
  }

  // ───────────── Barrido perezoso (en cada GET) ─────────────

  /** Genera lo que falte: trabajos de IA terminados y resúmenes diarios. Cada parte falla por separado sin romper el GET. */
  async sweep(memberId: string, now = new Date()) {
    await this.safely('trabajos de IA', () => this.sweepJobs(memberId, now));
    await this.safely('seguimientos', () => this.sweepFollowups(memberId, now));
    await this.safely('tareas', () => this.sweepTasks(memberId, now));
  }

  /** Trabajos del integrante terminados en las últimas 24 h sin notificación (la web pudo dejar de consultar). */
  private async sweepJobs(memberId: string, now: Date) {
    const since = new Date(now.getTime() - JOB_SWEEP_WINDOW_MS).toISOString();
    const rows = (unwrap(
      await this.db
        .from('ai_jobs')
        .select('id, kind, status, error, input, result')
        .eq('member_id', memberId)
        .in('status', TERMINAL_JOB_STATUSES)
        .gte('created_at', since),
    ) ?? []) as (JobForNotification & { result?: unknown })[];
    if (rows.length === 0) return;
    // Un `listo` cuyo JSON no sirve lo marcará `error` el GET del trabajo: se avisa igual que allí.
    const jobs = rows.map((j) =>
      j.status === 'listo' && !readable(j) ? { ...j, status: 'error', error: AI_JOB_MESSAGES.unreadable } : j,
    );
    const keys = jobs.map((j) => `job:${j.id}`);
    const done = (unwrap(
      await this.db.from('notifications').select('dedupe_key').eq('member_id', memberId).in('dedupe_key', keys),
    ) ?? []) as { dedupe_key: string }[];
    const seen = new Set(done.map((d) => d.dedupe_key));
    const missing = jobs.filter((j) => !seen.has(`job:${j.id}`));
    if (missing.length === 0) return;
    const accountIds = missing
      .map((j) => (j.kind === 'mensaje' ? j.input?.meta?.account_id : null))
      .filter((v): v is string => typeof v === 'string');
    const names = await this.accountNames(accountIds);
    for (const job of missing) {
      const accountId = job.input?.meta?.account_id;
      await this.notify(memberId, jobNotification(job, typeof accountId === 'string' ? names.get(accountId) : null));
    }
  }

  /** Resumen diario: cuentas del integrante con seguimiento para hoy o atrasado (fin de hoy en Bogotá). */
  private async sweepFollowups(memberId: string, now: Date) {
    const key = `seguimiento:${bogotaDate(now)}`;
    if (await this.hasKey(memberId, key)) return;
    const rows = (unwrap(
      await this.db
        .from('accounts')
        .select('id, name')
        .eq('owner_id', memberId)
        .lte('next_followup_at', endOfToday(now).toISOString())
        .not('status', 'in', CLOSED_LEAD_STATUSES)
        .order('next_followup_at', { ascending: true }),
    ) ?? []) as { id: string; name: string }[];
    if (rows.length === 0) return;
    const n = rows.length;
    await this.notify(memberId, {
      kind: 'seguimiento',
      title: n === 1 ? 'Tienes 1 seguimiento para hoy' : `Tienes ${n} seguimientos para hoy`,
      body: `${namesSummary(rows.map((r) => r.name))}.`,
      link: n === 1 ? `/prospectos/${rows[0].id}` : `/prospectos?due=1&owner=${memberId}`,
      account_id: n === 1 ? rows[0].id : null,
      dedupe_key: key,
    });
  }

  /** Resumen diario: tareas de proyecto asignadas al integrante, sin terminar, para hoy o vencidas. */
  private async sweepTasks(memberId: string, now: Date) {
    const today = bogotaDate(now);
    const key = `tarea:${today}`;
    if (await this.hasKey(memberId, key)) return;
    const rows = (unwrap(
      await this.db
        .from('project_tasks')
        .select('id, title, project_id, due_date')
        .eq('assignee_id', memberId)
        .neq('status', 'hecho')
        .lte('due_date', today)
        .order('due_date', { ascending: true }),
    ) ?? []) as { id: string; title: string; project_id: string; due_date: string }[];
    if (rows.length === 0) return;
    const n = rows.length;
    const projects = new Set(rows.map((r) => r.project_id));
    const overdue = rows.filter((r) => r.due_date < today).length;
    await this.notify(memberId, {
      kind: 'tarea',
      title: n === 1 ? 'Tienes 1 tarea para hoy o vencida' : `Tienes ${n} tareas para hoy o vencidas`,
      body: `${namesSummary(rows.map((r) => r.title))}.${overdue ? ` Vencidas: ${overdue}.` : ''}`,
      link: projects.size === 1 ? `/proyectos/${rows[0].project_id}` : '/proyectos',
      account_id: null,
      dedupe_key: key,
    });
  }

  // ───────────── internos ─────────────

  private async unreadCount(memberId: string): Promise<number> {
    const rows = unwrap(await this.db.from('notifications').select('id').eq('member_id', memberId).is('read_at', null)) as
      | { id: string }[]
      | null;
    return rows?.length ?? 0;
  }

  private async hasKey(memberId: string, key: string): Promise<boolean> {
    const res = await this.db.from('notifications').select('id').eq('member_id', memberId).eq('dedupe_key', key).maybeSingle();
    if (res.error) throw new Error(res.error.message);
    return !!res.data;
  }

  private async accountNames(ids: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const unique = [...new Set(ids)];
    if (unique.length === 0) return out;
    try {
      const res = await this.db.from('accounts').select('id, name').in('id', unique);
      for (const r of (res.data ?? []) as { id: string; name: string }[]) out.set(r.id, r.name);
    } catch {
      /* sin nombre: el texto queda genérico */
    }
    return out;
  }

  private async memberName(id: string | null | undefined): Promise<string | null> {
    if (!id) return null;
    try {
      const res = await this.db.from('members').select('full_name').eq('id', id).maybeSingle();
      const name = (res.data as { full_name?: unknown } | null)?.full_name;
      return typeof name === 'string' && name.trim() ? name.trim() : null;
    } catch {
      return null;
    }
  }

  private async safely(what: string, fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      this.logger.warn(`barrido de ${what}: ${(e as Error)?.message ?? e}`);
    }
  }
}
