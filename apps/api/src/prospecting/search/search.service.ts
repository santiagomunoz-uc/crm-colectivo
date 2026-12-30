import {
  BadGatewayException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_FALLBACK_BETA, AI_MESSAGES, AI_MODEL, ANTHROPIC_CLIENT } from '../../ai/ai.constants';
import { mapClaudeError } from '../../ai/ai.errors';
import { bogotaDate } from '../../common/calc';
import { AI_ENGINE, AiEngine, EnqueuedJob } from '../../ai/jobs/ai-engine';
import { AiJobsService } from '../../ai/jobs/ai-jobs.service';
import { searchJsonInstruction } from '../../ai/jobs/cli-prompt';
import { InjectSupabase } from '../../supabase/supabase.module';
import {
  REPORT_TOOL_DESCRIPTION,
  REPORT_TOOL_NAME,
  REPORT_TOOL_SCHEMA,
  SEARCH_DAILY_LIMIT,
  SEARCH_EFFORT,
  SEARCH_MAX_RESUMES,
  SEARCH_MAX_TOKENS,
  SEARCH_MESSAGES,
  SEARCH_MIN_REQUEST_MS,
  SEARCH_TIME_BUDGET_MS,
  SEARCH_USAGE_KIND,
  SEARCH_WEB_MAX_USES,
  SearchRegion,
} from './search.constants';
import { SEARCH_DEFAULT_RESULTS, SearchProspectsDto } from './search.dto';
import { countSearchesToday, loadExistingAccounts } from './search.data';
import { ExistingAccount, extractRawCandidates, postProcessCandidates, SearchCandidate } from './search.postprocess';
import { buildSearchUserMessage, SEARCH_SYSTEM_PROMPT } from './search.prompt';

type Msg = Anthropic.Beta.BetaMessage;

/** Nombres fijos de las líneas (CONTRACT.md · Contexto de negocio). */
export const SERVICE_LINE_NAMES: Record<number, string> = {
  1: 'Diseño mecánico y CAD',
  2: 'Automatización y software',
  3: 'Mantenimiento y flotas',
  4: 'SST y ambiental',
  5: 'Proyectos y documentos',
  6: 'Línea abierta',
};

export interface SearchResult {
  query: string;
  model: string;
  searches_used: number;
  remaining_today: number;
  candidates: SearchCandidate[];
}

export interface SearchQuota {
  limit: number;
  used: number;
  remaining_today: number;
}

/** Herramientas de la petición. Con región Colombia, la búsqueda se ubica en Colombia (sin ciudad). */
export function buildSearchTools(region?: SearchRegion | null): Anthropic.Beta.BetaToolUnion[] {
  const webSearch: Anthropic.Beta.BetaWebSearchTool20260318 = {
    type: 'web_search_20260318',
    name: 'web_search',
    max_uses: SEARCH_WEB_MAX_USES,
  };
  if (region === 'Colombia') {
    // Solo país: fijar Bogotá sesgaba las búsquedas regionales (p. ej. consultoría ambiental en los departamentos).
    webSearch.user_location = { type: 'approximate', country: 'CO', timezone: 'America/Bogota' };
  }
  return [
    webSearch,
    {
      name: REPORT_TOOL_NAME,
      description: REPORT_TOOL_DESCRIPTION,
      strict: true,
      input_schema: REPORT_TOOL_SCHEMA as unknown as Anthropic.Beta.BetaTool.InputSchema,
    },
  ];
}

/** Búsquedas web de una respuesta: bloques `server_tool_use` de web_search, o el contador de `usage` si es mayor. */
export function countWebSearches(response: Msg): number {
  const blocks = (response.content ?? []).filter((b) => b.type === 'server_tool_use' && b.name === 'web_search').length;
  const usage = response.usage?.server_tool_use?.web_search_requests ?? 0;
  return Math.max(blocks, typeof usage === 'number' ? usage : 0);
}

class ModelRunError extends Error {
  constructor(
    readonly http: HttpException,
    /** true si el modelo llegó a ejecutarse (y pudo buscar): la búsqueda cuenta para el límite diario. */
    readonly charged: boolean,
    readonly searches: number,
  ) {
    super('model run failed');
  }
}

@Injectable()
export class ProspectSearchService {
  private readonly logger = new Logger('ProspectSearch');

  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    @Inject(ANTHROPIC_CLIENT) private readonly client: Anthropic | null,
    @Inject(AI_ENGINE) private readonly engine: AiEngine,
    private readonly jobs: AiJobsService,
  ) {}

  // ───────────── Límite diario ─────────────

  private usedToday(memberId: string, now: Date): Promise<number> {
    return countSearchesToday(this.db, memberId, now);
  }

  async quota(memberId: string | undefined): Promise<SearchQuota> {
    if (!memberId) throw new ForbiddenException(SEARCH_MESSAGES.noMember);
    const used = await this.usedToday(memberId, new Date());
    return { limit: SEARCH_DAILY_LIMIT, used, remaining_today: Math.max(0, SEARCH_DAILY_LIMIT - used) };
  }

  /** Registra la búsqueda. Si falla, se registra en el log y no se rompe la respuesta. */
  private async recordUsage(memberId: string, query: string, results: number | null): Promise<void> {
    try {
      const res = await this.db.from('ai_usage').insert({ member_id: memberId, kind: SEARCH_USAGE_KIND, query, results });
      if (res.error) this.logger.error(`ai_usage: no se pudo registrar (${res.error.code ?? 'sin código'})`);
    } catch {
      this.logger.error('ai_usage: no se pudo registrar');
    }
  }

  // ───────────── Búsqueda ─────────────

  /** Con motor `api` responde los candidatos; con `cli` encola el trabajo (la cuota se cuenta al encolar). */
  async search(dto: SearchProspectsDto, memberId: string | undefined, authUserId?: string): Promise<SearchResult | EnqueuedJob> {
    const cli = this.engine === 'cli';
    if (!cli && !this.client) throw new ServiceUnavailableException(AI_MESSAGES.notConfigured);
    if (!memberId) throw new ForbiddenException(SEARCH_MESSAGES.noMember);

    const now = new Date();
    const used = await this.usedToday(memberId, now);
    if (used >= SEARCH_DAILY_LIMIT) throw new HttpException(SEARCH_MESSAGES.limit, HttpStatus.TOO_MANY_REQUESTS);

    const maxResults = dto.max_results ?? SEARCH_DEFAULT_RESULTS;
    const user = buildSearchUserMessage({
      query: dto.query,
      region: dto.region ?? null,
      kind: dto.kind ?? null,
      serviceLine: dto.service_line_id ? { id: dto.service_line_id, name: SERVICE_LINE_NAMES[dto.service_line_id] } : null,
      maxResults,
      today: bogotaDate(now),
    });

    if (cli) {
      const job = await this.jobs.enqueue('busqueda', memberId, authUserId, {
        system: SEARCH_SYSTEM_PROMPT,
        user: `${user}\n${searchJsonInstruction(maxResults)}`,
        meta: {
          query: dto.query,
          filters: { region: dto.region ?? null, kind: dto.kind ?? null, service_line_id: dto.service_line_id ?? null },
          max_results: maxResults,
        },
      });
      // results = null: se sabe cuántos hubo cuando el CLI termina.
      await this.recordUsage(memberId, dto.query, null);
      return job;
    }

    let run: { input: unknown; model: string; searches: number };
    try {
      run = await this.runModel(user, buildSearchTools(dto.region));
    } catch (e) {
      if (!(e instanceof ModelRunError)) throw e;
      if (e.charged) await this.recordUsage(memberId, dto.query, 0);
      throw e.http;
    }

    const raw = extractRawCandidates(run.input);
    if (!raw) {
      this.logger.warn('Claude API: reportar_candidatos sin lista de candidatos');
      await this.recordUsage(memberId, dto.query, 0);
      throw new BadGatewayException(SEARCH_MESSAGES.failed);
    }

    let candidates: SearchCandidate[];
    try {
      candidates = postProcessCandidates(raw, { maxResults, kind: dto.kind ?? null, existing: await this.loadExisting() });
    } catch (e) {
      // El modelo ya buscó: la búsqueda cuenta aunque falle la BD.
      await this.recordUsage(memberId, dto.query, 0);
      throw e;
    }
    await this.recordUsage(memberId, dto.query, candidates.length);

    return {
      query: dto.query,
      model: run.model,
      searches_used: run.searches,
      remaining_today: Math.max(0, SEARCH_DAILY_LIMIT - used - 1),
      candidates,
    };
  }

  private loadExisting(): Promise<ExistingAccount[]> {
    return loadExistingAccounts(this.db);
  }

  /**
   * Bucle manual: llama al modelo, reanuda `pause_turn` (máx. 3 veces, devolviendo el contenido tal cual como
   * mensaje del asistente y sin mensaje extra del usuario) y termina cuando aparece `reportar_candidatos`.
   */
  private async runModel(user: string, tools: Anthropic.Beta.BetaToolUnion[]) {
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: user }];
    const deadline = Date.now() + SEARCH_TIME_BUDGET_MS;
    let container: string | undefined;
    let searches = 0;
    let responses = 0;
    const fail = (reason: string): never => {
      this.logger.warn(`Claude API: ${reason}`);
      throw new ModelRunError(new BadGatewayException(SEARCH_MESSAGES.failed), true, searches);
    };

    for (let resumes = 0; ; resumes++) {
      const remaining = deadline - Date.now();
      if (responses > 0 && remaining < SEARCH_MIN_REQUEST_MS) fail('sin tiempo para reanudar pause_turn');

      let response: Msg;
      try {
        // Opus 5.5: sin `thinking`, sin temperature/top_p y sin tool_choice forzado (400): se guía con el prompt.
        response = await this.client!.beta.messages.create(
          {
            model: AI_MODEL,
            max_tokens: SEARCH_MAX_TOKENS,
            betas: [AI_FALLBACK_BETA],
            fallbacks: 'default',
            output_config: { effort: SEARCH_EFFORT },
            system: SEARCH_SYSTEM_PROMPT,
            messages: [...messages],
            tools,
            tool_choice: { type: 'auto' },
            ...(container ? { container } : {}),
          },
          { timeout: Math.max(SEARCH_MIN_REQUEST_MS, remaining), maxRetries: 0 },
        );
      } catch (e) {
        // Un error HTTP de la API en la primera petición = el modelo no corrió (no cuenta). Un timeout o un fallo
        // de conexión pudo ocurrir con búsquedas ya hechas, y uno tras una pausa también: cuentan.
        const rejectedUpfront = responses === 0 && e instanceof Anthropic.APIError && typeof e.status === 'number';
        throw new ModelRunError(mapClaudeError(e, this.logger, SEARCH_MESSAGES.failed), !rejectedUpfront, searches);
      }
      responses++;
      searches += countWebSearches(response);
      if (response.container?.id) container = response.container.id;

      const stop = response.stop_reason;
      if (stop === 'refusal') fail('el modelo rechazó la búsqueda (refusal)');
      if (stop === 'max_tokens' || stop === 'model_context_window_exceeded') fail(`stop_reason=${stop}`);

      const report = (response.content ?? []).find(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use' && b.name === REPORT_TOOL_NAME,
      );
      if (report) return { input: report.input, model: response.model, searches };

      if (stop === 'pause_turn') {
        if (resumes >= SEARCH_MAX_RESUMES) fail(`sigue en pause_turn tras ${SEARCH_MAX_RESUMES} reanudaciones`);
        messages.push({ role: 'assistant', content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
        continue;
      }
      fail(`terminó sin reportar candidatos (stop_reason=${stop})`);
    }
  }
}
