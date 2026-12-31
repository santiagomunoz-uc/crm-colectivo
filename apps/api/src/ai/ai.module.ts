import { Body, Controller, Get, HttpCode, Module, Param, Post, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import type { Response } from 'express';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import { NotificationsModule } from '../notifications/notifications.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { ANTHROPIC_CLIENT } from './ai.constants';
import { GenerateMessageDto } from './ai.dto';
import { AiService } from './ai.service';
import { GenerationRateLimiter } from './rate-limit';
import { AI_ENGINE, isEnqueued, resolveEngine } from './jobs/ai-engine';
import { AiJobsService } from './jobs/ai-jobs.service';

@Controller('ai')
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly jobs: AiJobsService,
  ) {}

  /** Genera un borrador de mensaje en frío. No guarda nada. Motor `cli` → 202 con el trabajo encolado. */
  @Post('message')
  @HttpCode(200)
  async message(@Body() dto: GenerateMessageDto, @Res({ passthrough: true }) res: Response, @CurrentUser() user?: AuthUser) {
    const out = await this.ai.generateMessage(dto, user?.member_id, user?.id);
    if (isEnqueued(out)) res.status(202);
    return out;
  }

  /** Estado de un trabajo del motor `cli` (solo quien lo creó). */
  @Get('jobs/:id')
  job(@Param('id') id: string, @CurrentUser() user?: AuthUser) {
    return this.jobs.get(id, user?.member_id, user?.id);
  }

  /** Motor activo y workers en línea. */
  @Get('engine')
  engine() {
    return this.jobs.engineStatus();
  }
}

@Module({
  imports: [NotificationsModule, PreferencesModule],
  controllers: [AiController],
  providers: [
    AiService,
    AiJobsService,
    {
      provide: AI_ENGINE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => resolveEngine(config.get<string>('AI_ENGINE'), config.get<string>('ANTHROPIC_API_KEY')),
    },
    { provide: GenerationRateLimiter, useFactory: () => new GenerationRateLimiter() },
    {
      provide: ANTHROPIC_CLIENT,
      inject: [ConfigService],
      // Sin clave → null: el endpoint responde 503. La clave nunca se imprime.
      useFactory: (config: ConfigService): Anthropic | null => {
        const apiKey = config.get<string>('ANTHROPIC_API_KEY')?.trim();
        return apiKey ? new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 }) : null;
      },
    },
  ],
  // La búsqueda de prospectos (ProspectingModule) reutiliza el mismo cliente, el motor y la cola.
  exports: [ANTHROPIC_CLIENT, AI_ENGINE, AiJobsService],
})
export class AiModule {}
