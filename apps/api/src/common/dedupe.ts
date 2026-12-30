/**
 * Detección de duplicados de cuentas (CONTRACT.md · Prospección · Duplicados). Funciones puras.
 *
 * Es duplicado si coincide cualquiera: nombre normalizado, dominio (de `website` o del `email` corporativo)
 * o `platform_url` (sin `?query`, `#hash` ni `/` final).
 */

export type DuplicateReason = 'nombre' | 'dominio' | 'enlace';

/** Sufijos societarios que se quitan del final del nombre (ya normalizado: minúsculas, sin puntuación). */
export const LEGAL_SUFFIXES = [
  'sas', 's a s', 'sa', 's a', 'ltda', 'limitada', 'inc', 'llc', 'ltd', 'gmbh', 'sl', 's l', 'srl',
  'sa de cv', 'spa', 'bv', 'plc', 'co', 'corp', 'corporation', 'company', 'cia',
] as const;

/** Proveedores de correo gratuito: su dominio no identifica a la empresa. Se compara la primera etiqueta. */
export const FREE_MAIL_PROVIDERS = [
  'gmail', 'googlemail', 'hotmail', 'outlook', 'yahoo', 'ymail', 'live', 'msn', 'icloud', 'me', 'mac',
  'protonmail', 'proton', 'aol', 'gmx', 'yandex', 'mail', 'zohomail',
] as const;

/**
 * Sitios compartidos (plataformas, redes, portales de contratación): un `website` o correo en ellos no
 * identifica a una empresa, así que no se usan para emparejar por dominio. Se compara el dominio completo
 * o cualquier subdominio suyo.
 */
export const SHARED_HOSTS = [
  'workana.com', 'freelancer.com', 'upwork.com', 'fiverr.com', 'linkedin.com', 'facebook.com', 'instagram.com',
  'twitter.com', 'x.com', 'wa.me', 'whatsapp.com', 'google.com', 'sites.google.com', 'wixsite.com',
  'secop.gov.co', 'colombiacompra.gov.co', 'ted.europa.eu', 'usaspending.gov', 'sam.gov',
  'contractsfinder.service.gov.uk', 'find-tender.service.gov.uk',
] as const;

// Sufijos sin espacios: "S.A.S." → "s a s", "S.p.A." → "s p a", "S.A. de C.V." → "s a de c v" se reconocen
// porque las últimas palabras, juntas, forman un sufijo ("sas", "spa", "sadecv").
const COMPACT_SUFFIXES = new Set(LEGAL_SUFFIXES.map((s) => s.replace(/ /g, '')));
const MAX_SUFFIX_TOKENS = Math.max(...LEGAL_SUFFIXES.map((s) => s.replace(/ /g, '').length));

const clean = (v: string | null | undefined): string => (typeof v === 'string' ? v.trim() : '');

/** Minúsculas, sin tildes, sin puntuación, sin sufijos societarios finales, espacios colapsados. */
export function normalizeName(name: string | null | undefined): string {
  const base = clean(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!base) return '';
  const tokens = base.split(' ');
  for (let changed = true; changed; ) {
    changed = false;
    // Nunca se deja el nombre vacío ("S.A." a secas se compara tal cual).
    for (let k = Math.min(MAX_SUFFIX_TOKENS, tokens.length - 1); k >= 1; k--) {
      if (COMPACT_SUFFIXES.has(tokens.slice(tokens.length - k).join(''))) {
        tokens.splice(tokens.length - k, k);
        changed = true;
        break;
      }
    }
  }
  return tokens.join(' ');
}

function isSharedHost(host: string): boolean {
  return SHARED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

function isFreeMail(host: string): boolean {
  return (FREE_MAIL_PROVIDERS as readonly string[]).includes(host.split('.')[0]);
}

/** Host de una URL o dominio sin protocolo, ruta, puerto ni `www.`; null si no parece un dominio. */
function hostOf(value: string): string | null {
  let v = value.toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  v = v.split(/[/?#]/)[0];
  v = v.replace(/^[^@]*@/, ''); // user:pass@host
  v = v.replace(/:\d*$/, '').replace(/\.+$/, '').replace(/^www\d*\./, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v)) return null;
  return v;
}

/**
 * Dominio de un `website` o de un `email`. Para correos gratuitos (gmail, hotmail…) devuelve null.
 * También null para sitios compartidos (Workana, LinkedIn, SECOP…) y valores que no parecen dominio.
 */
export function domainOf(value: string | null | undefined): string | null {
  const v = clean(value);
  if (!v) return null;
  const isEmail = !v.includes('://') && /^[^\s@/]+@[^\s@/]+$/.test(v);
  const host = hostOf(isEmail ? v.split('@')[1] : v);
  if (!host) return null;
  if (isEmail && isFreeMail(host)) return null;
  if (isSharedHost(host)) return null;
  return host;
}

/** `platform_url` exacto, sin `?query`, `#hash` ni `/` final. */
export function normalizePlatformUrl(url: string | null | undefined): string {
  return clean(url).split('#')[0].split('?')[0].replace(/\/+$/, '');
}

export interface DedupeCandidate {
  name?: string | null;
  website?: string | null;
  email?: string | null;
  platform_url?: string | null;
}

export interface DedupeExisting extends DedupeCandidate {
  id: string;
  name: string;
  status: string;
  owner_code?: string | null;
}

export interface Duplicate {
  id: string;
  name: string;
  status: string;
  owner_code: string | null;
  reason: DuplicateReason;
}

export interface DedupeKeys {
  name: string;
  domain: string | null;
  link: string;
}

/** Claves de comparación de una cuenta; '' / null = no compara por esa vía. */
export function dedupeKeys(c: DedupeCandidate): DedupeKeys {
  return {
    name: normalizeName(c.name),
    domain: domainOf(c.website) ?? domainOf(c.email),
    link: normalizePlatformUrl(c.platform_url),
  };
}

/** Motivo de coincidencia entre dos juegos de claves (enlace > dominio > nombre), o null. */
export function matchReason(a: DedupeKeys, b: DedupeKeys): DuplicateReason | null {
  if (a.link && a.link === b.link) return 'enlace';
  if (a.domain && a.domain === b.domain) return 'dominio';
  if (a.name && a.name === b.name) return 'nombre';
  return null;
}

/**
 * Índice en memoria para comparar muchas filas (importación) sin recorrer todo cada vez.
 * `T` es lo que se devuelve al encontrar una coincidencia.
 */
export class DedupeIndex<T> {
  private readonly byName = new Map<string, T[]>();
  private readonly byDomain = new Map<string, T[]>();
  private readonly byLink = new Map<string, T[]>();

  add(c: DedupeCandidate, value: T): void {
    const k = dedupeKeys(c);
    const push = (m: Map<string, T[]>, key: string | null) => key && (m.get(key) ?? m.set(key, []).get(key)!).push(value);
    push(this.byName, k.name);
    push(this.byDomain, k.domain);
    push(this.byLink, k.link);
  }

  /** Coincidencias (sin repetir) con su motivo, en orden enlace → dominio → nombre. */
  find(c: DedupeCandidate, limit = Infinity): { value: T; reason: DuplicateReason }[] {
    const k = dedupeKeys(c);
    const out: { value: T; reason: DuplicateReason }[] = [];
    const seen = new Set<T>();
    const take = (m: Map<string, T[]>, key: string | null, reason: DuplicateReason) => {
      if (!key) return;
      for (const v of m.get(key) ?? []) {
        if (out.length >= limit) return;
        if (seen.has(v)) continue;
        seen.add(v);
        out.push({ value: v, reason });
      }
    };
    take(this.byLink, k.link, 'enlace');
    take(this.byDomain, k.domain, 'dominio');
    take(this.byName, k.name, 'nombre');
    return out;
  }
}

/** Cuentas de `existing` que duplican a `candidate` (máx `limit`, 5 por defecto). */
export function findDuplicates(candidate: DedupeCandidate, existing: DedupeExisting[], limit = 5): Duplicate[] {
  const index = new DedupeIndex<DedupeExisting>();
  for (const e of existing) index.add(e, e);
  return index.find(candidate, limit).map(({ value, reason }) => ({
    id: value.id,
    name: value.name,
    status: value.status,
    owner_code: value.owner_code ?? null,
    reason,
  }));
}
