import type { JobForNotification, NotifyInput } from './notifications.constants';

const clip = (s: string, max = 120) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** "A", "A y B", "A, B y C", "A, B, C y 2 más". */
export function namesSummary(names: string[], shown = 3): string {
  const list = names.filter(Boolean);
  if (list.length <= shown) {
    if (list.length <= 1) return list[0] ?? '';
    return `${list.slice(0, -1).join(', ')} y ${list[list.length - 1]}`;
  }
  return `${list.slice(0, shown).join(', ')} y ${list.length - shown} más`;
}

/** Notificación de un trabajo de IA terminado (`listo` → ia_listo; `error`/`vencido` → ia_error). */
export function jobNotification(job: JobForNotification, accountName?: string | null): NotifyInput {
  const meta = job.input?.meta ?? {};
  const ok = job.status === 'listo';
  const dedupe_key = `job:${job.id}`;
  if (job.kind === 'busqueda') {
    const query = typeof meta.query === 'string' && meta.query.trim() ? clip(meta.query.trim()) : null;
    return {
      kind: ok ? 'ia_listo' : 'ia_error',
      title: ok ? 'La búsqueda con IA terminó' : 'La búsqueda con IA falló',
      body: ok ? (query ? `«${query}». Revisa los candidatos.` : 'Revisa los candidatos.') : (job.error ?? 'Intenta de nuevo.'),
      link: '/prospeccion?tab=buscar',
      account_id: null,
      dedupe_key,
    };
  }
  const accountId = typeof meta.account_id === 'string' ? meta.account_id : null;
  const who = accountName ? ` para ${accountName}` : '';
  return {
    kind: ok ? 'ia_listo' : 'ia_error',
    title: ok ? `El borrador de mensaje${who} está listo` : `El mensaje con IA${who} falló`,
    body: ok ? 'Revísalo y edítalo antes de enviarlo.' : (job.error ?? 'Intenta de nuevo.'),
    link: accountId ? `/prospectos/${accountId}` : '/prospectos',
    account_id: accountId,
    dedupe_key,
  };
}

export function assignedOne(account: { id: string; name: string }, actorName: string | null): NotifyInput {
  return {
    kind: 'asignado',
    title: `Te asignaron un prospecto: ${account.name}`,
    body: actorName ? `Te lo asignó ${actorName}.` : null,
    link: `/prospectos/${account.id}`,
    account_id: account.id,
  };
}

export function assignedBatch(
  ownerId: string,
  accounts: { id: string; name: string }[],
  batchId: string,
  actorName: string | null,
): NotifyInput {
  const by = actorName ? ` Importó ${actorName}.` : '';
  if (accounts.length === 1) {
    return {
      ...assignedOne(accounts[0], null),
      title: `Te asignaron un prospecto (importación): ${accounts[0].name}`,
      body: by.trim() || null,
      dedupe_key: `import:${batchId}`,
    };
  }
  return {
    kind: 'asignado',
    title: `Te asignaron ${accounts.length} prospectos (importación)`,
    body: `${namesSummary(accounts.map((a) => a.name))}.${by}`,
    link: `/prospectos?owner=${ownerId}`,
    account_id: null,
    dedupe_key: `import:${batchId}`,
  };
}
