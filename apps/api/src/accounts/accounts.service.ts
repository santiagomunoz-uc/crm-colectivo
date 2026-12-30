import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { countByStatus, endOfToday, statusChangePatch } from '../common/calc';
import { chunk, compact, unwrap, unwrapDeleted, unwrapOne } from '../common/db';
import { LEAD_STATUS_LABELS, LEAD_STATUSES, LeadStatus } from '../common/enums';
import { qualify } from '../common/qualification';
import { MembersService } from '../members/members.service';
import { NotificationsService } from '../notifications/notifications.service';
import { InjectSupabase } from '../supabase/supabase.module';
import {
  ChangeStatusDto,
  ConvertAccountDto,
  CreateAccountDto,
  CreateContactDto,
  ListAccountsQuery,
  UpdateAccountDto,
  UpdateContactDto,
} from './accounts.dto';

/** Cuenta con su responsable embebido. */
export const ACCOUNT_WITH_OWNER = '*, owner:members!accounts_owner_id_fkey(*)';

@Injectable()
export class AccountsService {
  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    private readonly members: MembersService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(q: ListAccountsQuery) {
    let query = this.db.from('accounts').select(ACCOUNT_WITH_OWNER);
    if (q.status) query = query.eq('status', q.status);
    if (q.owner_id) query = query.eq('owner_id', q.owner_id);
    if (q.kind) query = query.eq('kind', q.kind);
    if (q.region) query = query.eq('region', q.region);
    if (q.priority_only) query = query.not('priority', 'is', null);
    if (q.due) query = query.lte('next_followup_at', endOfToday(new Date()).toISOString());
    if (q.q) {
      // Se quitan los caracteres con significado en la sintaxis `or=(...)` de PostgREST.
      const term = q.q.replace(/[,()"\\%*]/g, ' ').trim();
      if (term) {
        const like = `%${term}%`;
        // Valor entre comillas: nombres como "S.A.S." traen caracteres reservados (. :) de or=()
        query = query.or(['name', 'city', 'country', 'sector', 'offer'].map((c) => `${c}.ilike."${like}"`).join(','));
      }
    }
    query = query.order('priority', { ascending: true, nullsFirst: false }).order('name', { ascending: true });
    const rows = (unwrap(await query) ?? []) as Record<string, any>[];
    const deciders = await this.accountsWithDecisionMaker(rows.map((r) => r.id as string));
    return rows.map((r) => ({
      ...r,
      qualification: qualify(r, deciders.has(r.id) ? [{ is_decision_maker: true }] : []),
    }));
  }

  /** Ids (de `ids`) que tienen algún contacto `is_decision_maker`. Una consulta por cada 150 cuentas. */
  private async accountsWithDecisionMaker(ids: string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (const part of chunk(ids, 150)) {
      const rows = unwrap(
        await this.db.from('contacts').select('account_id').eq('is_decision_maker', true).in('account_id', part),
      ) as { account_id: string }[];
      for (const r of rows ?? []) out.add(r.account_id);
    }
    return out;
  }

  async pipeline() {
    const rows = unwrap(await this.db.from('accounts').select('status'));
    return countByStatus(rows ?? [], LEAD_STATUSES);
  }

  async findOne(id: string) {
    const res = await this.db
      .from('accounts')
      .select(
        `${ACCOUNT_WITH_OWNER}, contacts(*),
         activities!activities_account_id_fkey(*, member:members!activities_member_id_fkey(*)),
         projects!projects_account_id_fkey(*, lead:members!projects_lead_id_fkey(*))`,
      )
      .eq('id', id)
      .order('created_at', { referencedTable: 'contacts', ascending: true })
      .order('occurred_at', { referencedTable: 'activities', ascending: false })
      .order('created_at', { referencedTable: 'projects', ascending: false })
      .maybeSingle();
    const account = unwrapOne(res, 'Cuenta') as Record<string, any>;
    return { ...account, qualification: qualify(account, account.contacts) };
  }

  /** Cuenta + owner (forma que devuelven create/update/status). */
  async getWithOwner(id: string) {
    return unwrapOne(await this.db.from('accounts').select(ACCOUNT_WITH_OWNER).eq('id', id).maybeSingle(), 'Cuenta');
  }

  async create(dto: CreateAccountDto, memberId?: string | null) {
    const row: Record<string, unknown> = compact({ ...dto });
    if (row.added_by === undefined && memberId) row.added_by = memberId;
    if (dto.status && dto.status !== 'frio') {
      const patch = statusChangePatch(dto.status, new Date());
      if (dto.next_followup_at === undefined) row.next_followup_at = patch.next_followup_at;
      if (dto.last_contact_at === undefined && patch.last_contact_at) row.last_contact_at = patch.last_contact_at;
    }
    const created = unwrap(await this.db.from('accounts').insert(row).select(ACCOUNT_WITH_OWNER).single()) as Record<string, any>;
    // Aviso al responsable si lo asignó otro integrante (nunca lanza).
    await this.notifications.notifyAssigned(
      { id: created.id, name: created.name },
      created.owner_id as string | null,
      memberId ?? null,
    );
    return created;
  }

  async update(id: string, dto: UpdateAccountDto, memberId?: string | null) {
    const patch = compact({ ...dto }) as Record<string, unknown>;
    delete patch.status; // el estado solo cambia por POST /accounts/:id/status
    if (Object.keys(patch).length === 0) return this.getWithOwner(id);
    // Responsable anterior: solo se avisa si de verdad cambió.
    let previousOwner: string | null | undefined;
    if (typeof patch.owner_id === 'string') {
      const prev = await this.db.from('accounts').select('owner_id').eq('id', id).maybeSingle();
      previousOwner = (prev.data as { owner_id?: string | null } | null)?.owner_id ?? null;
    }
    const res = await this.db.from('accounts').update(patch).eq('id', id).select(ACCOUNT_WITH_OWNER).maybeSingle();
    const updated = unwrapOne(res, 'Cuenta') as Record<string, any>;
    if (typeof patch.owner_id === 'string' && patch.owner_id !== previousOwner) {
      await this.notifications.notifyAssigned({ id: updated.id, name: updated.name }, patch.owner_id, memberId ?? null);
    }
    return updated;
  }

  /** Proyecto abierto confirmado: `verified_at = now` + actividad `nota`. */
  async verify(id: string, memberId?: string | null) {
    await this.getStatus(id); // 404 si no existe
    const now = new Date().toISOString();
    unwrap(await this.db.from('accounts').update({ verified_at: now }).eq('id', id));
    unwrap(
      await this.db.from('activities').insert({
        account_id: id,
        member_id: memberId ?? null,
        type: 'nota',
        summary: 'Proyecto verificado: sigue abierto',
        occurred_at: now,
      }),
    );
    return this.getWithOwner(id);
  }

  async remove(id: string) {
    return unwrapDeleted(await this.db.from('accounts').delete().eq('id', id).select('id'), 'Cuenta');
  }

  async changeStatus(id: string, dto: ChangeStatusDto, authUserId?: string) {
    const current = await this.getStatus(id);
    const now = new Date();
    const patch = statusChangePatch(dto.status, now);
    // Validar el integrante ANTES de escribir: sin transacción, un member_id inexistente dejaba la cuenta cambiada sin actividad.
    if (dto.member_id) {
      const exists = await this.db.from('members').select('id').eq('id', dto.member_id).maybeSingle();
      if (!exists.data) throw new BadRequestException('member_id no corresponde a ningún integrante');
    }
    const memberId = dto.member_id ?? (await this.members.memberIdForUser(authUserId));
    unwrap(await this.db.from('accounts').update(patch).eq('id', id));
    await this.logStatusChange({
      account_id: id,
      member_id: memberId,
      from: current,
      to: dto.status,
      summary: dto.note,
      occurred_at: now,
    });
    return this.getWithOwner(id);
  }

  async convert(id: string, dto: ConvertAccountDto, authUserId?: string) {
    const account = unwrapOne(
      await this.db.from('accounts').select('id, name, status, owner_id, service_line_id').eq('id', id).maybeSingle(),
      'Cuenta',
    ) as { id: string; name: string; status: LeadStatus; owner_id: string | null; service_line_id: number | null };
    if (account.status === 'ganado') {
      throw new ConflictException('La cuenta ya fue convertida. Para otro proyecto del mismo cliente usa "Nuevo proyecto".');
    }

    const projectRow = compact({
      account_id: id,
      name: dto.name,
      status: 'anticipo_pendiente',
      package: dto.package,
      billing: dto.billing,
      lead_id: dto.lead_id,
      sold_by_id: dto.sold_by_id ?? account.owner_id ?? undefined,
      amount_cop: dto.amount_cop,
      estimated_hours: dto.estimated_hours,
      service_line_ids: dto.service_line_ids ?? (account.service_line_id ? [account.service_line_id] : undefined),
    });
    const project = unwrap(await this.db.from('projects').insert(projectRow).select('*').single()) as { id: string };

    const now = new Date();
    const upd = await this.db.from('accounts').update(statusChangePatch('ganado', now)).eq('id', id);
    if (upd.error) {
      // Sin transacciones en PostgREST: se deshace el proyecto si la cuenta no se pudo actualizar.
      await this.db.from('projects').delete().eq('id', project.id);
      unwrap(upd);
    }
    const memberId = await this.members.memberIdForUser(authUserId);
    await this.logStatusChange({
      account_id: id,
      project_id: project.id,
      member_id: memberId,
      from: account.status,
      to: 'ganado',
      summary: `Convertida en proyecto: ${dto.name}`,
      occurred_at: now,
    });
    return project;
  }

  // ───────────── Contactos ─────────────

  async addContact(accountId: string, dto: CreateContactDto) {
    await this.getStatus(accountId); // 404 si la cuenta no existe
    return unwrap(await this.db.from('contacts').insert({ ...compact({ ...dto }), account_id: accountId }).select('*').single());
  }

  async updateContact(id: string, dto: UpdateContactDto) {
    const patch = compact({ ...dto });
    if (Object.keys(patch).length === 0) {
      return unwrapOne(await this.db.from('contacts').select('*').eq('id', id).maybeSingle(), 'Contacto');
    }
    return unwrapOne(await this.db.from('contacts').update(patch).eq('id', id).select('*').maybeSingle(), 'Contacto');
  }

  async removeContact(id: string) {
    return unwrapDeleted(await this.db.from('contacts').delete().eq('id', id).select('id'), 'Contacto');
  }

  // ───────────── internos ─────────────

  private async getStatus(id: string): Promise<LeadStatus> {
    const row = unwrapOne(await this.db.from('accounts').select('status').eq('id', id).maybeSingle(), 'Cuenta') as {
      status: LeadStatus;
    };
    return row.status;
  }

  private async logStatusChange(a: {
    account_id: string;
    project_id?: string;
    member_id: string | null;
    from: LeadStatus;
    to: LeadStatus;
    summary?: string;
    occurred_at: Date;
  }) {
    const summary =
      a.summary?.trim() || `Estado: ${LEAD_STATUS_LABELS[a.from]} → ${LEAD_STATUS_LABELS[a.to]}`;
    const res = await this.db.from('activities').insert({
      account_id: a.account_id,
      project_id: a.project_id ?? null,
      member_id: a.member_id,
      type: 'cambio_estado',
      summary,
      from_status: a.from,
      to_status: a.to,
      occurred_at: a.occurred_at.toISOString(),
    });
    unwrap(res);
  }
}

