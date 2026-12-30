import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { compact, unwrap } from '../common/db';
import { InjectSupabase } from '../supabase/supabase.module';
import { CreateTemplateDto, UpdateTemplateDto } from './templates.dto';

const WHAT = 'Plantilla';

/** 404 con el texto en femenino (unwrapOne dice “no encontrado”). */
function found<T>(row: T | null | undefined): T {
  if (row == null || (Array.isArray(row) && row.length === 0)) throw new NotFoundException('Plantilla no encontrada');
  return row;
}

/** Plantillas de mensaje (`message_templates`). */
@Injectable()
export class TemplatesService {
  constructor(@InjectSupabase() private readonly db: SupabaseClient) {}

  async list() {
    return unwrap(await this.db.from('message_templates').select('*').order('audience').order('name'));
  }

  async findOne(id: string) {
    return found(unwrap(await this.db.from('message_templates').select('*').eq('id', id).maybeSingle(), WHAT));
  }

  async create(dto: CreateTemplateDto) {
    const row = { name: dto.name, language: dto.language, audience: dto.audience, body: dto.body };
    return unwrap(await this.db.from('message_templates').insert(row).select('*').single(), WHAT);
  }

  async update(id: string, dto: UpdateTemplateDto) {
    const patch = compact({ name: dto.name, language: dto.language, audience: dto.audience, body: dto.body });
    if (Object.keys(patch).length === 0) return this.findOne(id);
    return found(unwrap(await this.db.from('message_templates').update(patch).eq('id', id).select('*').maybeSingle(), WHAT));
  }

  async remove(id: string): Promise<{ ok: true }> {
    found(unwrap(await this.db.from('message_templates').delete().eq('id', id).select('id'), WHAT));
    return { ok: true };
  }
}

@Controller('templates')
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get()
  list() {
    return this.templates.list();
  }

  @Post()
  create(@Body() dto: CreateTemplateDto) {
    return this.templates.create(dto);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTemplateDto) {
    return this.templates.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.templates.remove(id);
  }
}

@Module({ controllers: [TemplatesController], providers: [TemplatesService], exports: [TemplatesService] })
export class TemplatesModule {}
