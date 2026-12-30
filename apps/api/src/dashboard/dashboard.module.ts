import { Controller, Get, Injectable, Module } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { countByStatus, endOfToday, funnelFromActivities, monthRange } from '../common/calc';
import { unwrap } from '../common/db';
import { CLOSED_LEAD_STATUSES, CLOSED_PROJECT_STATUSES, LEAD_STATUSES, PROJECT_STATUSES } from '../common/enums';
import { MembersModule } from '../members/members.module';
import { MembersService } from '../members/members.service';
import { ACCOUNT_WITH_OWNER } from '../accounts/accounts.service';
import { InjectSupabase } from '../supabase/supabase.module';

const inList = (values: readonly string[]) => `(${values.join(',')})`;

@Injectable()
export class DashboardService {
  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    private readonly members: MembersService,
  ) {}

  async get() {
    const now = new Date();
    const month = monthRange(now);

    const [accounts, projects, funnelActs, followups, top, hours, members] = await Promise.all([
      this.db.from('accounts').select('status'),
      this.db.from('projects').select('status, amount_cop'),
      this.db
        .from('activities')
        .select('id, account_id, to_status')
        .eq('type', 'cambio_estado')
        .in('to_status', ['contactado', 'diagnostico', 'cotizacion', 'ganado'])
        .gte('occurred_at', month.start.toISOString())
        .lt('occurred_at', month.end.toISOString()),
      this.db
        .from('accounts')
        .select(ACCOUNT_WITH_OWNER)
        .lte('next_followup_at', endOfToday(now).toISOString())
        .order('next_followup_at', { ascending: true })
        .limit(20),
      this.db
        .from('accounts')
        .select(ACCOUNT_WITH_OWNER)
        .not('priority', 'is', null)
        .not('status', 'in', inList(CLOSED_LEAD_STATUSES))
        .order('priority', { ascending: true })
        .order('name', { ascending: true }),
      this.db.from('time_entries').select('member_id, hours').gte('worked_on', month.startDate).lt('worked_on', month.endDate),
      this.members.list(),
    ]);

    const accountRows = unwrap(accounts) as { status: string }[];
    const projectRows = unwrap(projects) as { status: string; amount_cop: number | string | null }[];
    const hourRows = unwrap(hours) as { member_id: string; hours: number | string }[];

    const hoursBy = new Map<string, number>();
    for (const h of hourRows) hoursBy.set(h.member_id, (hoursBy.get(h.member_id) ?? 0) + Number(h.hours));

    return {
      pipeline: countByStatus(accountRows, LEAD_STATUSES),
      funnel_month: funnelFromActivities(unwrap(funnelActs) as { account_id: string | null; to_status: string | null }[]),
      followups_due: unwrap(followups),
      top_priority: unwrap(top),
      projects_by_status: countByStatus(projectRows, PROJECT_STATUSES),
      hours_month_by_member: members.map((m) => ({
        member_id: m.id,
        code: m.code,
        full_name: m.full_name,
        hours: Math.round((hoursBy.get(m.id) ?? 0) * 100) / 100,
      })),
      totals: {
        accounts: accountRows.length,
        open_projects: projectRows.filter((p) => !CLOSED_PROJECT_STATUSES.includes(p.status as never)).length,
        revenue_cop: projectRows
          .filter((p) => p.status !== 'cancelado')
          .reduce((sum, p) => sum + (Number(p.amount_cop) || 0), 0),
      },
    };
  }
}

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  get() {
    return this.dashboard.get();
  }
}

@Module({ imports: [MembersModule], controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
