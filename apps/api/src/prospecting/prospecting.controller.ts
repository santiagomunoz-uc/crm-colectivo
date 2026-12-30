import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import { CheckDuplicateDto, ImportDto } from './prospecting.dto';
import { ProspectingService } from './prospecting.service';

@Controller('prospecting')
export class ProspectingController {
  constructor(private readonly prospecting: ProspectingService) {}

  @Post('check')
  @HttpCode(200)
  check(@Body() dto: CheckDuplicateDto) {
    return this.prospecting.check(dto);
  }

  @Post('import')
  @HttpCode(200)
  import(@Body() dto: ImportDto, @CurrentUser() user?: AuthUser) {
    return this.prospecting.import(dto, user?.member_id ?? null);
  }

  @Get('batches')
  batches() {
    return this.prospecting.batches();
  }

  @Delete('batches/:id')
  undo(@Param('id', ParseUUIDPipe) id: string) {
    return this.prospecting.undoBatch(id);
  }

  @Get('summary')
  summary() {
    return this.prospecting.summary();
  }
}
