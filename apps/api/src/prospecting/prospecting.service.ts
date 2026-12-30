import { Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { CreateAccountDto } from '../accounts/accounts.dto';
import { ACCOUNT_WITH_OWNER } from '../accounts/accounts.service';
import { weekRange } from '../common/calc';
import { chunk, compact, fetchAll, unwrap, unwrapOne } from '../common/db';
import { DedupeExisting, DedupeIndex, DuplicateReason, findDuplicates } from '../common/dedupe';
import { QUALIFICATION_CHECKS, qualify } from '../common/qualification';
import { MembersService } from '../members/members.service';
import { NotificationsService } from '../notifications/notifications.service';
import { InjectSupabase } from '../supabase/supabase.module';
import { CheckDuplicateDto, ImportDto } from './prospecting.dto';

type Row = Record<string, any>;

/** Metas del plan interno (CONTRACT.md · Prospección). */
export const PROSPECTING_DEADLINE = '2027-01-29';
export const PROSPECTING_GOALS = { ready_per_member: 13, ready_total: 50, weekly_new_contacts: 3 } as const;
export const MESSAGE_CHECK = { window: 25, min_conversations: 3 } as const;
/** Estados que cuentan como "conversación" en el control del mensaje. */
export const CONVERSATION_STATUSES = ['respondio', 'diagnostico', 'cotizacion', 'ganado'];
/** Un proyecto abierto se vuelve a verificar si su última verificación tiene más de 3 días. */
export const STALE_DAYS = 3;

const DAY_MS = 86_400_000;
const IN_CHUNK = 150;
const DEDUPE_COLUMNS = 'id, name, status, website, email, platform_url, owner:members!accounts_owner_id_fkey(code)';

export interface ImportRowResult {
  index: number;
  result: 'nuevo' | 'duplicado' | 'invalido';
  errors: string[];
  duplicate?: { id: string | null; name: string; reason: DuplicateReason; index?: number };
}

const time = (v: unknown): number => (v ? new Date(String(v)).getTime() : NaN);

@Injectable()
export class ProspectingService {
  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    private readonly members: MembersService,
    private readonly notifications: NotificationsService,
  ) {}

  // ───────────── Duplicados ─────────────

  async check(dto: CheckDuplicateDto) {
    return { duplicates: findDuplicates(dto, await this.loadExisting(), 5) };
  }

  /** Columnas mínimas de todas las cuentas para comparar (paginado más allá de 1000). */
  private async loadExisting(): Promise<DedupeExisting[]> {
    const rows = await fetchAll<Row>((from, to) =>
      this.db.from('accounts').select(DEDUPE_COLUMNS).order('id', { ascending: true }).range(from, to),
    );
    return rows.map((r) => ({ ...r, owner_code: r.owner?.code ?? null }) as DedupeExisting);
  }

  // ───────────── Importación ─────────────

  async import(dto: ImportDto, memberId: string | null) {
    const existing = new DedupeIndex<DedupeExisting>();
    for (const e of await this.loadExisting()) existing.add(e, e);
    const inFile = new DedupeIndex<{ index: number; name: string }>();

    const results: ImportRowResult[] = [];
    const fresh: { index: number; dto: CreateAccountDto }[] = [];

    for (let index = 0; index < dto.rows.length; index++) {
      const { value, errors } = await validateAccountRow(dto.rows[index]);
      if (!value) {
        results.push({ index, result: 'invalido', errors });
        continue;
      }
      const inDb = existing.find(value, 1)[0];
      if (inDb) {
        results.push({
          index,
          result: 'duplicado',
          errors: [],
          duplicate: { id: inDb.value.id, name: inDb.value.name, reason: inDb.reason },
        });
        continue;
      }
      const earlier = inFile.find(value, 1)[0];
      if (earlier) {
        results.push({
          index,
          result: 'duplicado',
          errors: [],
          duplicate: { id: null, name: earlier.value.name, reason: earlier.reason, index: earlier.value.index },
        });
        continue;
      }
      inFile.add(value, { index, name: value.name });
      fresh.push({ index, dto: value });
      results.push({ index, result: 'nuevo', errors: [] });
    }

    let batchId: string | null = null;
    if (!dto.dry_run && fresh.length > 0) {
      const batch = unwrap(
        await this.db
          .from('import_batches')
          .insert({ source: dto.source, file_name: dto.file_name ?? null, created_by: memberId, row_count: fresh.length })
          .select('id')
          .single(),
      ) as { id: string };
      batchId = batch.id;

      const payload = fresh.map(({ dto: row }) => {
        const r = compact({ ...row }) as Row;
        return {
          ...r,
          status: 'frio',
          source: r.source ?? dto.source,
          added_by: memberId,
          import_batch_id: batch.id,
        };
      });
      const res = await this.db.from('accounts').insert(payload).select('id');
      if (res.error) {
        // Sin transacciones en PostgREST: si las cuentas no entran, no queda un lote vacío.
        await this.db.from('import_batches').delete().eq('id', batch.id);
        unwrap(res);
      }
      // Los duplicados dentro del archivo apuntan ahora a la cuenta recién creada.
      const created = (res.data ?? []) as { id: string }[];
      const idByIndex = new Map(fresh.map((f, i) => [f.index, created[i]?.id ?? null]));
      for (const r of results) {
        if (r.duplicate && r.duplicate.id === null && r.duplicate.index != null) {
          r.duplicate.id = idByIndex.get(r.duplicate.index) ?? null;
        }
      }
      // Una notificación por responsable (distinto de quien importa) con el conteo del lote. Nunca lanza.
      await this.notifications.notifyImportAssignments(
        batch.id,
        fresh.map((f, i) => ({ id: created[i]?.id ?? '', name: f.dto.name, owner_id: f.dto.owner_id ?? null })),
        memberId,
      );
    }

    return {
      batch_id: batchId,
      created: fresh.length,
      skipped: results.length - fresh.length,
      rows: results,
    };
  }

  // ───────────── Lotes ─────────────

  async batches() {
    const batches = (unwrap(
      await this.db
        .from('import_batches')
        .select('id, source, file_name, row_count, created_at, created_by:members!import_batches_created_by_fkey(code, full_name)')
        .order('created_at', { ascending: false })
        .limit(20),
    ) ?? []) as Row[];
    const remaining = new Map<string, number>();
    for (const part of chunk(batches.map((b) => b.id as string), IN_CHUNK)) {
      const rows = await fetchAll<Row>((from, to) =>
        this.db
          .from('accounts')
          .select('id, import_batch_id')
          .in('import_batch_id', part)
          .order('id', { ascending: true })
          .range(from, to),
      );
      for (const r of rows) remaining.set(r.import_batch_id, (remaining.get(r.import_batch_id) ?? 0) + 1);
    }
    return batches.map((b) => ({
      id: b.id,
      source: b.source,
      file_name: b.file_name ?? null,
      row_count: b.row_count,
      created_at: b.created_at,
      created_by: b.created_by ? { code: b.created_by.code, full_name: b.created_by.full_name } : null,
      remaining: remaining.get(b.id) ?? 0,
    }));
  }

  /** Deshace un lote: borra sus cuentas que siguen en `frio` y sin actividades. */
  async undoBatch(id: string) {
    unwrapOne(await this.db.from('import_batches').select('id').eq('id', id).maybeSingle(), 'Lote');
    const accounts = await fetchAll<Row>((from, to) =>
      this.db.from('accounts').select('id, status').eq('import_batch_id', id).order('id', { ascending: true }).range(from, to),
    );
    const withActivity = new Set<string>();
    for (const part of chunk(accounts.map((a) => a.id as string), IN_CHUNK)) {
      const acts = unwrap(await this.db.from('activities').select('account_id').in('account_id', part)) as Row[];
      for (const a of acts ?? []) withActivity.add(a.account_id);
    }
    const deletable = accounts.filter((a) => a.status === 'frio' && !withActivity.has(a.id)).map((a) => a.id as string);
    let deleted = 0;
    for (const part of chunk(deletable, IN_CHUNK)) {
      const gone = unwrap(await this.db.from('accounts').delete().in('id', part).select('id')) as Row[];
      deleted += gone?.length ?? 0;
    }
    const kept = accounts.length - deleted;
    if (kept === 0) unwrap(await this.db.from('import_batches').delete().eq('id', id));
    return { deleted, kept };
  }

  // ───────────── Resumen ─────────────

  async summary() {
    const now = new Date();
    const week = weekRange(now);
    const weekStart = week.start.getTime();
    const weekEnd = week.end.getTime();

    const [accounts, deciderRows, contactedActs, members] = await Promise.all([
      fetchAll<Row>((from, to) =>
        this.db.from('accounts').select(ACCOUNT_WITH_OWNER).order('id', { ascending: true }).range(from, to),
      ),
      fetchAll<Row>((from, to) =>
        this.db
          .from('contacts')
          .select('id, account_id')
          .eq('is_decision_maker', true)
          .order('id', { ascending: true })
          .range(from, to),
      ),
      fetchAll<Row>((from, to) =>
        this.db
          .from('activities')
          .select('id, account_id, member_id, occurred_at')
          .eq('type', 'cambio_estado')
          .eq('to_status', 'contactado')
          .order('occurred_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to),
      ),
      this.members.list(),
    ]);

    const deciders = new Set(deciderRows.map((c) => c.account_id as string));
    const qual = new Map(
      accounts.map((a) => [a.id as string, qualify(a, deciders.has(a.id) ? [{ is_decision_maker: true }] : [])]),
    );
    const cold = accounts.filter((a) => a.status === 'frio');
    const isReady = (a: Row) => qual.get(a.id)!.ready;
    const inWeek = (v: unknown) => {
      const t = time(v);
      return t >= weekStart && t < weekEnd;
    };

    const memberRows = members.map((m) => {
      const owned = cold.filter((a) => a.owner_id === m.id);
      return {
        member_id: m.id,
        code: m.code,
        full_name: m.full_name,
        color: m.color,
        owned_cold: owned.length,
        ready: owned.filter(isReady).length,
        added_week: accounts.filter((a) => a.added_by === m.id && inWeek(a.created_at)).length,
        contacted_week: contactedActs.filter((x) => x.member_id === m.id && inWeek(x.occurred_at)).length,
      };
    });

    // Últimas 25 cuentas distintas que pasaron a 'contactado' (las actividades vienen de la más reciente a la más vieja).
    const statusById = new Map(accounts.map((a) => [a.id as string, a.status as string]));
    const window: string[] = [];
    const seen = new Set<string>();
    for (const act of contactedActs) {
      if (window.length >= MESSAGE_CHECK.window) break;
      const id = act.account_id as string | null;
      if (!id || seen.has(id) || !statusById.has(id)) continue;
      seen.add(id);
      window.push(id);
    }
    const conversations = window.filter((id) => CONVERSATION_STATUSES.includes(statusById.get(id)!)).length;

    const staleBefore = now.getTime() - STALE_DAYS * DAY_MS;
    const stale = accounts
      .filter(
        (a) =>
          a.kind === 'proyecto_abierto' &&
          a.status === 'frio' &&
          (a.verified_at == null || time(a.verified_at) < staleBefore),
      )
      .sort((x, y) => {
        if (x.verified_at == null && y.verified_at != null) return -1;
        if (y.verified_at == null && x.verified_at != null) return 1;
        const d = (time(x.verified_at) || 0) - (time(y.verified_at) || 0);
        return d !== 0 ? d : String(x.name).localeCompare(String(y.name), 'es');
      })
      .slice(0, 20);

    const candidates = cold.filter((a) => a.conflict !== true);

    return {
      deadline: PROSPECTING_DEADLINE,
      goals: { ...PROSPECTING_GOALS },
      members: memberRows,
      totals: {
        cold: cold.length,
        ready: cold.filter(isReady).length,
        unassigned_cold: cold.filter((a) => a.owner_id == null).length,
        conflicts: accounts.filter((a) => a.conflict === true).length,
      },
      message_check: {
        window: MESSAGE_CHECK.window,
        contacted: window.length,
        conversations,
        min_conversations: MESSAGE_CHECK.min_conversations,
        alert: window.length >= MESSAGE_CHECK.window && conversations < MESSAGE_CHECK.min_conversations,
      },
      stale_open_projects: stale,
      missing: QUALIFICATION_CHECKS.map(({ key }) => ({
        key,
        count: candidates.filter((a) => !qual.get(a.id)!.checks.find((c) => c.key === key)!.ok).length,
      })),
    };
  }
}

// ───────────── Validación de filas ─────────────

/**
 * Valida una fila con las mismas reglas que `POST /api/accounts` (CreateAccountDto).
 * Recorta textos y trata las celdas vacías como no enviadas. Quita campos desconocidos.
 */
export async function validateAccountRow(raw: unknown): Promise<{ value: CreateAccountDto | null; errors: string[] }> {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { value: null, errors: ['La fila no es un objeto con campos'] };
  }
  const cleaned: Row = {};
  for (const [k, v] of Object.entries(raw as Row)) {
    if (typeof v === 'string') {
      const t = v.trim();
      if (t !== '') cleaned[k] = t;
    } else if (v !== undefined) cleaned[k] = v;
  }
  const dto = plainToInstance(CreateAccountDto, cleaned);
  const errs = await validate(dto, { whitelist: true, forbidUnknownValues: false });
  if (errs.length) return { value: null, errors: errs.flatMap(spanishMessages) };
  // La importación siempre crea en frío; quién la consiguió lo pone el servicio.
  delete dto.status;
  delete dto.added_by;
  return { value: dto, errors: [] };
}

const number = (msg: string) => msg.match(/-?\d+(\.\d+)?/)?.[0] ?? '';

/** Mensajes de class-validator en español, uno por restricción incumplida. */
export function spanishMessages(e: ValidationError): string[] {
  const p = e.property;
  const c = e.constraints ?? {};
  if (c.isNotEmpty || (e.value === undefined && Object.keys(c).length)) return [`${p}: es obligatorio`];
  return Object.entries(c).map(([key, msg]) => {
    switch (key) {
      case 'isString':
        return `${p}: debe ser texto`;
      case 'isIn':
        return `${p}: valor no permitido (opciones: ${msg.split(': ').slice(1).join(': ')})`;
      case 'isInt':
        return `${p}: debe ser un número entero`;
      case 'isNumber':
        return `${p}: debe ser un número`;
      case 'min':
        return `${p}: debe ser mayor o igual a ${number(msg)}`;
      case 'max':
        return `${p}: debe ser menor o igual a ${number(msg)}`;
      case 'isUUID':
        return `${p}: debe ser un identificador (UUID) válido`;
      case 'isISO8601':
        return `${p}: debe ser una fecha válida (AAAA-MM-DD)`;
      case 'isBoolean':
        return `${p}: debe ser verdadero o falso`;
      case 'maxLength':
        return `${p}: es demasiado largo`;
      default:
        return `${p}: valor inválido`;
    }
  });
}
