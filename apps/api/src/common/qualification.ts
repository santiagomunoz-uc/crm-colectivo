/**
 * Calificación de una cuenta en frío (CONTRACT.md · Prospección · Calificación). Se calcula, nunca se guarda.
 */

export const QUALIFICATION_CHECKS = [
  { key: 'senal', label: 'Señal de compra' },
  { key: 'linea', label: 'Encaja con una línea' },
  { key: 'canal', label: 'Sabemos cómo contactarlo' },
  { key: 'responsable', label: 'Tiene responsable' },
  { key: 'oferta', label: 'Sabemos qué ofrecerle' },
  { key: 'decisor', label: 'Sabemos quién decide' },
] as const;

export type QualificationKey = (typeof QUALIFICATION_CHECKS)[number]['key'];

export interface QualifiableAccount {
  kind?: string | null;
  recent_award?: string | null;
  service_line_id?: number | null;
  channel?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  platform_url?: string | null;
  owner_id?: string | null;
  offer?: string | null;
  conflict?: boolean | null;
}

export interface Qualification {
  score: number;
  ready: boolean;
  checks: { key: QualificationKey; label: string; ok: boolean }[];
}

const filled = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';

/**
 * Seis chequeos; `score` = cuántos se cumplen. `ready` = canal && responsable && oferta && !conflict.
 * Sin `contacts` (no se cargaron), `decisor` cuenta como false.
 */
export function qualify(
  account: QualifiableAccount,
  contacts?: { is_decision_maker?: boolean | null }[] | null,
): Qualification {
  const ok: Record<QualificationKey, boolean> = {
    senal: account.kind === 'proyecto_abierto' || filled(account.recent_award),
    linea: account.service_line_id != null,
    canal:
      account.channel != null &&
      [account.email, account.phone, account.website, account.platform_url].some(filled),
    responsable: account.owner_id != null,
    oferta: filled(account.offer),
    decisor: (contacts ?? []).some((c) => c?.is_decision_maker === true),
  };
  const checks = QUALIFICATION_CHECKS.map((c) => ({ key: c.key, label: c.label, ok: ok[c.key] }));
  return {
    score: checks.filter((c) => c.ok).length,
    ready: ok.canal && ok.responsable && ok.oferta && account.conflict !== true,
    checks,
  };
}
