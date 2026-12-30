import { Body, Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { isEnqueued } from '../../ai/jobs/ai-engine';
import { AuthUser, CurrentUser } from '../../auth/current-user.decorator';
import { SearchProspectsDto } from './search.dto';
import { ProspectSearchService } from './search.service';

@Controller('prospecting/search')
export class ProspectSearchController {
  constructor(private readonly search: ProspectSearchService) {}

  /** Busca prospectos en internet con IA. No guarda cuentas: el resultado pasa por la importación. Motor `cli` → 202. */
  @Post()
  @HttpCode(200)
  async run(@Body() dto: SearchProspectsDto, @Res({ passthrough: true }) res: Response, @CurrentUser() user?: AuthUser) {
    const out = await this.search.search(dto, user?.member_id, user?.id);
    if (isEnqueued(out)) res.status(202);
    return out;
  }

  @Get('quota')
  quota(@CurrentUser() user?: AuthUser) {
    return this.search.quota(user?.member_id);
  }
}
