import { Body, Controller, Get, Module, Put } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import { UpdateAiEnginesDto } from './preferences.dto';
import { PreferencesService } from './preferences.service';

/** Preferencias del integrante que hace la petición. */
@Controller('me')
export class PreferencesController {
  constructor(private readonly prefs: PreferencesService) {}

  /** Motor de IA preferido para buscar prospectos y redactar mensajes ('auto' por defecto). */
  @Get('ai-engines')
  getAiEngines(@CurrentUser() user?: AuthUser) {
    return this.prefs.getAiEngines(user?.id);
  }

  @Put('ai-engines')
  setAiEngines(@Body() dto: UpdateAiEnginesDto, @CurrentUser() user?: AuthUser) {
    return this.prefs.setAiEngines(user?.id, dto);
  }
}

@Module({
  controllers: [PreferencesController],
  providers: [PreferencesService],
  exports: [PreferencesService],
})
export class PreferencesModule {}
