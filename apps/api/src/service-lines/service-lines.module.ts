import { Controller, Get, Injectable, Module } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { unwrap } from '../common/db';
import { InjectSupabase } from '../supabase/supabase.module';

@Injectable()
export class ServiceLinesService {
  constructor(@InjectSupabase() private readonly db: SupabaseClient) {}

  async list() {
    return unwrap(await this.db.from('service_lines').select('*').order('id'));
  }
}

@Controller('service-lines')
export class ServiceLinesController {
  constructor(private readonly lines: ServiceLinesService) {}

  @Get()
  list() {
    return this.lines.list();
  }
}

@Module({ controllers: [ServiceLinesController], providers: [ServiceLinesService] })
export class ServiceLinesModule {}
