import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { InjectSupabase } from '../supabase/supabase.module';
import { AiEnginePrefs, normalizeAiEngines } from './ai-engines';
import { UpdateAiEnginesDto } from './preferences.dto';

const NOT_FOUND = 'No se encontró tu usuario';
const UNAVAILABLE = 'No se pudo leer o guardar tu preferencia. Intenta de nuevo.';

/**
 * Preferencias por integrante en `user_metadata` de Supabase Auth (sin tablas nuevas).
 * Al guardar se lee el metadata actual y se mezcla: nunca se borran otras claves.
 */
@Injectable()
export class PreferencesService {
  private readonly logger = new Logger('Preferencias');

  constructor(@InjectSupabase() private readonly db: SupabaseClient) {}

  async getAiEngines(authUserId: string | undefined): Promise<AiEnginePrefs> {
    const user = await this.loadUser(authUserId);
    return normalizeAiEngines(user.user_metadata?.ai_engines);
  }

  async setAiEngines(authUserId: string | undefined, dto: UpdateAiEnginesDto): Promise<AiEnginePrefs> {
    const user = await this.loadUser(authUserId);
    const existing = (user.user_metadata ?? {}) as Record<string, unknown>;
    const next = normalizeAiEngines({ ...normalizeAiEngines(existing.ai_engines), ...compactDto(dto) });
    const res = await this.db.auth.admin.updateUserById(user.id, { user_metadata: { ...existing, ai_engines: next } });
    if (res.error) {
      this.logger.warn(`No se pudo guardar ai_engines (${res.error.status ?? 'sin código'})`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    return next;
  }

  private async loadUser(authUserId: string | undefined): Promise<User> {
    if (!authUserId) throw new NotFoundException(NOT_FOUND);
    const res = await this.db.auth.admin.getUserById(authUserId);
    if (res.error) {
      if (res.error.status === 404) throw new NotFoundException(NOT_FOUND);
      this.logger.warn(`No se pudo leer el usuario (${res.error.status ?? 'sin código'})`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    if (!res.data?.user) throw new NotFoundException(NOT_FOUND);
    return res.data.user;
  }
}

const compactDto = (dto: UpdateAiEnginesDto) => Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined));
