import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Controller,
  Headers,
  HttpCode,
  Inject,
  Injectable,
  Logger,
  Module,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AccountsModule } from '../accounts/accounts.module';
import { AccountsService } from '../accounts/accounts.service';
import { Public } from '../auth/public.decorator';
import { unwrap } from '../common/db';
import { InjectSupabase } from '../supabase/supabase.module';
import { HealthAccount, HealthDeps, planHealth, realHealthDeps } from './prospect-health';

export const HEALTH_DEPS = Symbol('HEALTH_DEPS');

export interface ProspectHealthResult {
  revisados: number;
  descartados: { id: string; name: string; motivo: string }[];
  sin_dato: number;
  duracion_ms: number;
}

/** Compara el secreto en tiempo constante (sobre hashes, así la longitud tampoco se filtra). */
export function secretMatches(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

@Injectable()
export class ProspectHealthService {
  private readonly logger = new Logger('RevisionProspectos');

  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    private readonly accounts: AccountsService,
    @Inject(HEALTH_DEPS) private readonly deps: HealthDeps,
  ) {}

  /** Solo cuentas en frío. Las activas o sin dato no se tocan; las inactivas pasan a `descartado` como un cambio manual. */
  async run(): Promise<ProspectHealthResult> {
    const started = this.deps.now();
    const rows = unwrap<HealthAccount[] | null>(
      await this.db.from('accounts').select('id, name, kind, website, platform, platform_url, owner_id').eq('status', 'frio'),
    ) ?? [];
    const plan = await planHealth(rows, this.deps);

    const descartados: ProspectHealthResult['descartados'] = [];
    let sinDato = plan.sin_dato;
    for (const { account, motivo } of plan.inactivos) {
      try {
        // Alguien pudo cambiarla mientras se revisaba: solo se descarta si sigue en frío.
        const now = await this.db.from('accounts').select('status').eq('id', account.id).maybeSingle();
        if ((now.data as { status?: string } | null)?.status !== 'frio') continue;
        await this.accounts.changeStatus(account.id, { status: 'descartado', note: `Revisión automática: ${motivo}` });
        descartados.push({ id: account.id, name: account.name, motivo });
      } catch {
        this.logger.warn(`No se pudo descartar la cuenta ${account.id}`);
        sinDato++;
      }
    }
    const result = { revisados: plan.revisados, descartados, sin_dato: sinDato, duracion_ms: this.deps.now() - started };
    this.logger.log(
      `Revisión de prospectos: ${result.revisados} revisados, ${descartados.length} descartados, ${sinDato} sin dato, ${Math.round(result.duracion_ms / 1000)} s`,
    );
    return result;
  }
}

/** Tareas programadas (GitHub Actions las llama con `Authorization: Bearer <CRON_SECRET>`). */
@Controller('cron')
export class CronController {
  constructor(
    private readonly health: ProspectHealthService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('prospect-health')
  @HttpCode(200)
  prospectHealth(@Headers('authorization') authorization?: string) {
    const secret = this.config.get<string>('CRON_SECRET')?.trim();
    if (!secret) throw new ServiceUnavailableException('CRON_SECRET no está configurado');
    const given = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? '';
    if (!secretMatches(given, secret)) throw new UnauthorizedException('Secreto inválido');
    return this.health.run();
  }
}

@Module({
  imports: [AccountsModule],
  controllers: [CronController],
  providers: [ProspectHealthService, { provide: HEALTH_DEPS, useFactory: realHealthDeps }],
})
export class CronModule {}
