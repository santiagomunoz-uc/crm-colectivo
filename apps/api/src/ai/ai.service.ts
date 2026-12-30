import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { unwrap } from '../common/db';
import { CONTACT_CHANNELS, ContactChannel, MESSAGE_LANGUAGES, MessageLanguage } from '../common/enums';
import { InjectSupabase } from '../supabase/supabase.module';
import {
  AI_FALLBACK_BETA,
  AI_MAX_TOKENS,
  AI_MESSAGES,
  AI_MODEL,
  ANTHROPIC_CLIENT,
  MESSAGE_OUTPUT_SCHEMA,
} from './ai.constants';
import { GeneratedMessage, GenerateMessageDto } from './ai.dto';
import { mapClaudeError } from './ai.errors';
import { ruleForAccount } from './outreach-rules';
import { buildMessagePrompt, PromptAccount, PromptContact, PromptTemplate } from './prompt';
import { GenerationRateLimiter } from './rate-limit';
import { AI_ENGINE, AiEngine, EnqueuedJob } from './jobs/ai-engine';
import { AiJobsService } from './jobs/ai-jobs.service';
import { MESSAGE_JSON_INSTRUCTION } from './jobs/cli-prompt';
import { finalizeMessage, parseMessageObject } from './message.postprocess';

export { finalizeMessage, parseMessageObject } from './message.postprocess';
export type { ParsedMessage } from './message.postprocess';

@Injectable()
export class AiService {
  private readonly logger = new Logger('AiService');

  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    @Inject(ANTHROPIC_CLIENT) private readonly client: Anthropic | null,
    private readonly limiter: GenerationRateLimiter,
    @Inject(AI_ENGINE) private readonly engine: AiEngine,
    private readonly jobs: AiJobsService,
  ) {}

  /** Con motor `api` responde el mensaje; con `cli` encola el trabajo y devuelve `{ job_id, … }`. */
  async generateMessage(
    dto: GenerateMessageDto,
    memberId: string | undefined,
    authUserId?: string,
  ): Promise<GeneratedMessage | EnqueuedJob> {
    const cli = this.engine === 'cli';
    if (!cli && !this.client) throw new ServiceUnavailableException(AI_MESSAGES.notConfigured);

    const account = unwrap<(PromptAccount & { id: string; channel?: string | null; language?: string | null; service_line_id?: number | null }) | null>(
      await this.db.from('accounts').select('*').eq('id', dto.account_id).maybeSingle(),
    );
    if (!account) throw new NotFoundException('Cuenta no encontrada');

    let template: PromptTemplate | null = null;
    if (dto.template_id) {
      template = unwrap<PromptTemplate | null>(
        await this.db.from('message_templates').select('name, language, audience, body').eq('id', dto.template_id).maybeSingle(),
      );
      if (!template) throw new NotFoundException('Plantilla no encontrada');
    }

    const contacts =
      unwrap<(PromptContact & { is_decision_maker?: boolean })[]>(
        await this.db
          .from('contacts')
          .select('full_name, position, is_decision_maker, created_at')
          .eq('account_id', account.id)
          .order('created_at'),
      ) ?? [];
    const decider = contacts.find((c) => c.is_decision_maker) ?? contacts[0] ?? null;
    const contact: PromptContact | null = decider ? { full_name: decider.full_name, position: decider.position ?? null } : null;

    const activities =
      unwrap<{ type: string; summary: string; occurred_at: string }[]>(
        await this.db
          .from('activities')
          .select('type, summary, occurred_at')
          .eq('account_id', account.id)
          .order('occurred_at', { ascending: false })
          .limit(3),
      ) ?? [];

    let sender = { full_name: 'Colectivo de Ingeniería Aplicada', role: null as string | null };
    if (memberId) {
      const m = unwrap<{ full_name: string; role: string | null } | null>(
        await this.db.from('members').select('full_name, role').eq('id', memberId).maybeSingle(),
      );
      if (m) sender = { full_name: m.full_name, role: m.role ?? null };
    }

    let serviceLineName: string | null = null;
    if (account.service_line_id != null) {
      const line = unwrap<{ name: string } | null>(
        await this.db.from('service_lines').select('name').eq('id', account.service_line_id).maybeSingle(),
      );
      serviceLineName = line?.name ?? null;
    }

    const channel: ContactChannel =
      dto.channel ??
      ((CONTACT_CHANNELS as readonly string[]).includes(account.channel ?? '') ? (account.channel as ContactChannel) : 'correo');
    const language: MessageLanguage =
      dto.language ??
      ((MESSAGE_LANGUAGES as readonly string[]).includes(account.language ?? '') ? (account.language as MessageLanguage) : 'es');

    const { system, user } = buildMessagePrompt({
      account,
      serviceLineName,
      contact,
      activities,
      template,
      sender,
      step: dto.step,
      channel,
      language,
      instructions: dto.instructions ?? null,
      rule: ruleForAccount(account.country, account.region),
    });

    // El límite se cobra justo antes de llamar al modelo (los 404/400 no cuentan).
    if (!this.limiter.take(memberId ?? 'anon')) {
      throw new HttpException(AI_MESSAGES.tooMany, HttpStatus.TOO_MANY_REQUESTS);
    }

    if (cli) {
      return this.jobs.enqueue('mensaje', memberId, authUserId, {
        system,
        user: `${user}\n${MESSAGE_JSON_INSTRUCTION}`,
        meta: { account_id: account.id, channel, language, step: dto.step },
      });
    }

    const response = await this.callModel(system, user);
    const parsed = this.parse(response);
    return finalizeMessage(parsed, { channel, language, step: dto.step, model: response.model });
  }

  private async callModel(system: string, user: string): Promise<Anthropic.Beta.BetaMessage> {
    try {
      // Opus 5.5 siempre razona: no se envía `thinking` (disabled/budget_tokens → 400), ni temperature/top_p, ni prefill.
      return await this.client!.beta.messages.create({
        model: AI_MODEL,
        max_tokens: AI_MAX_TOKENS,
        betas: [AI_FALLBACK_BETA],
        fallbacks: 'default',
        output_config: {
          effort: 'low',
          format: { type: 'json_schema', schema: MESSAGE_OUTPUT_SCHEMA as unknown as Record<string, unknown> },
        },
        system,
        messages: [{ role: 'user', content: user }],
      });
    } catch (e) {
      throw mapClaudeError(e, this.logger);
    }
  }

  private parse(response: Anthropic.Beta.BetaMessage): { subject: string | null; body: string; missing: string[] } {
    if (response.stop_reason !== 'end_turn' && response.stop_reason !== 'stop_sequence') {
      this.logger.warn(`Claude API: stop_reason=${response.stop_reason}`);
      throw new BadGatewayException(AI_MESSAGES.failed);
    }
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      this.logger.warn('Claude API: JSON inválido en la respuesta');
      throw new BadGatewayException(AI_MESSAGES.failed);
    }
    const parsed = parseMessageObject(data);
    if (!parsed) {
      this.logger.warn('Claude API: respuesta sin cuerpo');
      throw new BadGatewayException(AI_MESSAGES.failed);
    }
    return parsed;
  }
}
