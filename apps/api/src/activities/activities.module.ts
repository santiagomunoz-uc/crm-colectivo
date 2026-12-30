import { Body, Controller, Get, Injectable, Module, Post, Query } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import { compact, unwrap } from '../common/db';
import { CONTACT_ACTIVITY_TYPES } from '../common/enums';
import { MembersModule } from '../members/members.module';
import { MembersService } from '../members/members.service';
import { InjectSupabase } from '../supabase/supabase.module';
import { CreateActivityDto, ListActivitiesQuery } from './activities.dto';

const ACTIVITY_SELECT = '*, member:members!activities_member_id_fkey(*)';

@Injectable()
export class ActivitiesService {
  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    private readonly members: MembersService,
  ) {}

  async list(q: ListActivitiesQuery) {
    let query = this.db.from('activities').select(ACTIVITY_SELECT);
    if (q.account_id) query = query.eq('account_id', q.account_id);
    if (q.project_id) query = query.eq('project_id', q.project_id);
    query = query.order('occurred_at', { ascending: false });
    if (!q.account_id && !q.project_id) query = query.limit(100);
    return unwrap(await query);
  }

  async create(dto: CreateActivityDto, authUserId?: string) {
    const occurredAt = dto.occurred_at ?? new Date().toISOString();
    const memberId = dto.member_id ?? (await this.members.memberIdForUser(authUserId));
    const row = compact({ ...dto, member_id: memberId ?? undefined, occurred_at: occurredAt });
    const created = unwrap(await this.db.from('activities').insert(row).select(ACTIVITY_SELECT).single());
    if (dto.account_id && CONTACT_ACTIVITY_TYPES.includes(dto.type)) {
      // Una actividad registrada con fecha pasada no debe hacer retroceder el último contacto
      const cur = await this.db.from('accounts').select('last_contact_at').eq('id', dto.account_id).maybeSingle();
      const prev = (cur.data as { last_contact_at: string | null } | null)?.last_contact_at;
      if (!prev || new Date(prev).getTime() < new Date(occurredAt).getTime()) {
        unwrap(await this.db.from('accounts').update({ last_contact_at: occurredAt }).eq('id', dto.account_id));
      }
    }
    return created;
  }
}

@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Get()
  list(@Query() q: ListActivitiesQuery) {
    return this.activities.list(q);
  }

  @Post()
  create(@Body() dto: CreateActivityDto, @CurrentUser() user?: AuthUser) {
    return this.activities.create(dto, user?.id);
  }
}

@Module({
  imports: [MembersModule],
  controllers: [ActivitiesController],
  providers: [ActivitiesService],
})
export class ActivitiesModule {}
