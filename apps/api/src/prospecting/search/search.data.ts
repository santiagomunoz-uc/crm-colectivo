/** Consultas compartidas de la búsqueda (motor `api` y posproceso de trabajos del CLI). */
import type { SupabaseClient } from '@supabase/supabase-js';
import { startOfToday } from '../../common/calc';
import { fetchAll, unwrap } from '../../common/db';
import { SEARCH_USAGE_KIND } from './search.constants';
import { ExistingAccount } from './search.postprocess';

/** Búsquedas que el integrante registró hoy (día de Bogotá) en `ai_usage`. */
export async function countSearchesToday(db: SupabaseClient, memberId: string, now: Date): Promise<number> {
  const rows =
    unwrap<{ id: string }[]>(
      await db
        .from('ai_usage')
        .select('id')
        .eq('member_id', memberId)
        .eq('kind', SEARCH_USAGE_KIND)
        .gte('created_at', startOfToday(now).toISOString()),
    ) ?? [];
  return rows.length;
}

/** Columnas mínimas de todas las cuentas para marcar duplicados. */
export function loadExistingAccounts(db: SupabaseClient): Promise<ExistingAccount[]> {
  return fetchAll<ExistingAccount>((from, to) =>
    db.from('accounts').select('id, name, website, email, platform_url').order('id', { ascending: true }).range(from, to),
  );
}
