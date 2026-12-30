import { Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bogotaDate, computeQuote, computeSplit, taskProgress } from '../common/calc';
import { compact, unwrap, unwrapDeleted, unwrapOne } from '../common/db';
import { PROJECT_STATUS_LABELS, ProjectStatus } from '../common/enums';
import { MembersService } from '../members/members.service';
import { InjectSupabase } from '../supabase/supabase.module';
import {
  ChangeProjectStatusDto,
  CreateProjectDto,
  CreateTaskDto,
  CreateTimeEntryDto,
  ListProjectsQuery,
  UpdateProjectDto,
  UpdateTaskDto,
} from './projects.dto';

const LEAD = 'lead:members!projects_lead_id_fkey(*)';
const SOLD_BY = 'sold_by:members!projects_sold_by_id_fkey(*)';
const ACCOUNT_REF = 'account:accounts!projects_account_id_fkey(id, name)';

interface ProjectRow {
  id: string;
  account_id: string | null;
  name: string;
  status: ProjectStatus;
  amount_cop: number | null;
  platform_fee_cop: number;
  sold_by_id: string | null;
  estimated_hours: number | null;
  hourly_rate_cop: number;
  direct_costs_cop: number;
  [k: string]: unknown;
}

@Injectable()
export class ProjectsService {
  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    private readonly members: MembersService,
  ) {}

  async list(q: ListProjectsQuery) {
    let query = this.db.from('projects').select(`*, ${ACCOUNT_REF}, ${LEAD}, project_tasks(status)`);
    if (q.status) query = query.eq('status', q.status);
    if (q.lead_id) query = query.eq('lead_id', q.lead_id);
    if (q.account_id) query = query.eq('account_id', q.account_id);
    query = query.order('created_at', { ascending: false });
    const rows = unwrap(await query) as (ProjectRow & { project_tasks: { status: string }[] })[];
    return rows.map(({ project_tasks, ...p }) => ({ ...p, progress: taskProgress(project_tasks ?? []) }));
  }

  async findOne(id: string) {
    const res = await this.db
      .from('projects')
      .select(
        `*, account:accounts!projects_account_id_fkey(*), ${LEAD}, ${SOLD_BY},
         tasks:project_tasks(*, assignee:members!project_tasks_assignee_id_fkey(*)),
         time_entries(*, member:members!time_entries_member_id_fkey(*))`,
      )
      .eq('id', id)
      .order('position', { referencedTable: 'tasks', ascending: true })
      .order('worked_on', { referencedTable: 'time_entries', ascending: false })
      .maybeSingle();
    const project = unwrapOne(res, 'Proyecto') as ProjectRow & {
      tasks: { status: string }[];
      time_entries: { member_id: string; hours: number }[];
    };
    const members = await this.members.list();
    const split = computeSplit({
      amount_cop: project.amount_cop,
      platform_fee_cop: project.platform_fee_cop,
      sold_by_id: project.sold_by_id,
      time_entries: project.time_entries ?? [],
      members,
    });
    const quote = computeQuote(project);
    return { ...project, progress: taskProgress(project.tasks ?? []), split, quote };
  }

  async create(dto: CreateProjectDto) {
    const row: Record<string, unknown> = compact({ ...dto });
    if (dto.status === 'entregado' && dto.delivered_at === undefined) row.delivered_at = bogotaDate(new Date());
    return unwrap(await this.db.from('projects').insert(row).select(`*, ${ACCOUNT_REF}, ${LEAD}`).single());
  }

  async update(id: string, dto: UpdateProjectDto, authUserId?: string) {
    const { status, ...rest } = dto;
    const patch = compact(rest);
    if (Object.keys(patch).length > 0) {
      unwrapOne(await this.db.from('projects').update(patch).eq('id', id).select('id').maybeSingle(), 'Proyecto');
    }
    if (status) {
      const current = await this.getRow(id);
      if (current.status !== status) return this.changeStatus(id, { status }, authUserId);
    }
    return this.getShort(id);
  }

  async remove(id: string) {
    return unwrapDeleted(await this.db.from('projects').delete().eq('id', id).select('id'), 'Proyecto');
  }

  async changeStatus(id: string, dto: ChangeProjectStatusDto, authUserId?: string) {
    const current = await this.getRow(id);
    const now = new Date();
    const patch: Record<string, unknown> = { status: dto.status };
    if (dto.status === 'entregado') patch.delivered_at = bogotaDate(now);
    unwrap(await this.db.from('projects').update(patch).eq('id', id));

    const memberId = await this.members.memberIdForUser(authUserId);
    const label = `Proyecto «${current.name}»: ${PROJECT_STATUS_LABELS[current.status]} → ${PROJECT_STATUS_LABELS[dto.status]}`;
    unwrap(
      await this.db.from('activities').insert({
        account_id: current.account_id,
        project_id: id,
        member_id: memberId,
        type: 'cambio_estado',
        summary: dto.note?.trim() ? `${label}. ${dto.note.trim()}` : label,
        occurred_at: now.toISOString(),
      }),
    );
    return this.getShort(id);
  }

  // ───────────── Tareas ─────────────

  async addTask(projectId: string, dto: CreateTaskDto) {
    await this.getRow(projectId);
    const row: Record<string, unknown> = { ...compact({ ...dto }), project_id: projectId };
    if (dto.position === undefined) {
      const { count } = await this.db
        .from('project_tasks')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', projectId);
      row.position = count ?? 0;
    }
    return unwrap(await this.db.from('project_tasks').insert(row).select('*').single());
  }

  async updateTask(id: string, dto: UpdateTaskDto) {
    const patch = compact({ ...dto });
    if (Object.keys(patch).length === 0) {
      return unwrapOne(await this.db.from('project_tasks').select('*').eq('id', id).maybeSingle(), 'Tarea');
    }
    return unwrapOne(await this.db.from('project_tasks').update(patch).eq('id', id).select('*').maybeSingle(), 'Tarea');
  }

  async removeTask(id: string) {
    return unwrapDeleted(await this.db.from('project_tasks').delete().eq('id', id).select('id'), 'Tarea');
  }

  // ───────────── Horas ─────────────

  async addTimeEntry(projectId: string, dto: CreateTimeEntryDto) {
    await this.getRow(projectId);
    // `worked_on` por defecto = hoy en Bogotá (el `current_date` de Postgres es la fecha UTC del servidor).
    const row = { worked_on: bogotaDate(new Date()), ...compact({ ...dto }), project_id: projectId };
    return unwrap(
      await this.db
        .from('time_entries')
        .insert(row)
        .select('*, member:members!time_entries_member_id_fkey(*)')
        .single(),
    );
  }

  async removeTimeEntry(id: string) {
    return unwrapDeleted(await this.db.from('time_entries').delete().eq('id', id).select('id'), 'Registro de horas');
  }

  // ───────────── internos ─────────────

  private async getRow(id: string): Promise<ProjectRow> {
    return unwrapOne(await this.db.from('projects').select('*').eq('id', id).maybeSingle(), 'Proyecto') as ProjectRow;
  }

  /** Proyecto con account (id, name) y lead: forma devuelta por create/update/status. */
  private async getShort(id: string) {
    return unwrapOne(
      await this.db.from('projects').select(`*, ${ACCOUNT_REF}, ${LEAD}`).eq('id', id).maybeSingle(),
      'Proyecto',
    );
  }
}
