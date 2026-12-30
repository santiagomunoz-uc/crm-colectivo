import { Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { unwrap } from '../common/db';
import { InjectSupabase } from '../supabase/supabase.module';

export interface Member {
  id: string;
  code: string;
  full_name: string;
  role: string;
  color: string;
  email: string | null;
  auth_user_id: string | null;
  created_at: string;
}

@Injectable()
export class MembersService {
  constructor(@InjectSupabase() private readonly db: SupabaseClient) {}

  async list(): Promise<Member[]> {
    return unwrap(await this.db.from('members').select('*').order('code'));
  }

  /** Integrante vinculado al usuario de Supabase Auth (`members.auth_user_id`), o null. */
  async memberIdForUser(authUserId: string | undefined): Promise<string | null> {
    if (!authUserId) return null;
    const { data } = await this.db.from('members').select('id').eq('auth_user_id', authUserId).maybeSingle();
    return data?.id ?? null;
  }
}
