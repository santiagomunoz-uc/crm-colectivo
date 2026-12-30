/**
 * Validación y limpieza de lo que devuelve el modelo en `reportar_candidatos`. Funciones puras.
 * No se confía en la salida del modelo aunque la herramienta sea `strict`: se revalida todo aquí.
 */
import { DedupeCandidate, DedupeIndex, DuplicateReason } from '../../common/dedupe';
import {
  CANDIDATE_CONFIDENCE,
  CANDIDATE_SOURCES,
  CandidateConfidence,
  CandidateSource,
  CARROCERIAS_HINT,
  CARROCERIAS_RE,
} from './search.constants';

export interface SearchCandidate {
  index: number;
  name: string;
  kind: 'empresa' | 'proyecto_abierto';
  country: string;
  city: string | null;
  region: string | null;
  sector: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  contact_url: string | null;
  source: CandidateSource;
  source_url: string;
  signal: string;
  recent_award: string | null;
  offer: string;
  service_line_id: number | null;
  confidence: CandidateConfidence;
  duplicate: { id: string; name: string; reason: DuplicateReason } | null;
  conflict_hint: string | null;
}

export interface ExistingAccount extends DedupeCandidate {
  id: string;
  name: string;
}

export interface PostProcessOptions {
  maxResults: number;
  /** Tipo pedido en el filtro (se usa si el modelo manda uno inválido). */
  kind?: 'empresa' | 'proyecto_abierto' | null;
  existing: ExistingAccount[];
}

const EMAIL_RE = /[^\s@<>()[\]"',;:]+@[^\s@<>()[\]"',;:]+\.[a-z]{2,}/gi;
const MAX_TEXT = 300;
const MAX_URL = 2000;

/** Texto limpio: recortado, sin correos (nunca se guardan datos de contacto personales), largo acotado; '' → null. */
export function cleanText(v: unknown, max = MAX_TEXT): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(EMAIL_RE, '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** URL http/https válida (sin credenciales) o null. */
export function httpUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t || t.length > MAX_URL) return null;
  try {
    const u = new URL(t);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    if (!u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Sitio web: URL http(s) o dominio suelto (se le antepone https://). */
/** Prefijos de buzones de empresa (no de personas). Un correo que no empiece así se descarta. */
const ROLE_MAILBOX_RE =
  /^(info|informacion|contact[oa]?|contactenos|contactanos|contact-us|kontakt|mail|correo|email|general|sede|bogota|medellin|cali|barranquilla|cartagena|bucaramanga|cucuta|ibague|neiva|villavicencio|yopal|tunja|valledupar|monteria|pereira|manizales|pasto|santamarta|ventas|sales|vertrieb|comercial|ofertas|ofertes|offers|concursos|ausschreibung|angebote|tenders|bids|rfq|quotes|pedidos|orders|gerencia|administraci[oó]n|admin|proyectos|projects|ambiental|sst|hseq|hse|calidad|compras|licitaciones|cotizaciones|servicio(al)?cliente|atencion(al)?cliente|clientes|recepcion|oficina|office|hola|hello|empresa|consultoria|ingenieria|soporte|support|gestion|operaciones|mercadeo|marketing|negocios|business)([._-]?[a-z0-9]+)?$/i;

/** Correo corporativo genérico (info@, ventas@…) o null. Correos con nombre de persona se descartan. */
export function corporateEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase().replace(/^mailto:/, '');
  if (t.length > 120 || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(t)) return null;
  const [local, domain] = t.split('@');
  if (ROLE_MAILBOX_RE.test(local)) return t;
  // Buzón con el nombre de la empresa (modulnor@modulnor.com); no en correos gratuitos.
  const stem = domain.split('.')[0].replace(/[^a-z0-9]/g, '');
  const free = /^(gmail|hotmail|outlook|yahoo|live|icloud|aol|proton(mail)?)$/.test(stem);
  const l = local.replace(/[^a-z0-9]/g, '');
  return !free && stem.length >= 4 && (l === stem || l.startsWith(stem)) ? t : null;
}

/** Teléfono con 7 a 15 dígitos y solo caracteres de teléfono; si no, null. */
export function phoneNumber(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  if (!t || t.length > 40 || !/^[+\d\s().\-]+(\s*(ext\.?|extensión|x)\s*\d{1,6})?$/i.test(t)) return null;
  const digits = t.replace(/\D/g, '').length;
  return digits >= 7 && digits <= 21 ? t : null;
}

export function websiteUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t || t.includes('@')) return null;
  return httpUrl(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
}

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** Aviso de conflicto: el determinista (carrocerías) manda; si no aplica, se conserva la nota del modelo. */
export function conflictHint(raw: { name?: unknown; sector?: unknown; signal?: unknown; offer?: unknown; conflict_note?: unknown }): string | null {
  const haystack = [raw.name, raw.sector, raw.signal, raw.offer].filter((x) => typeof x === 'string').join(' ');
  if (CARROCERIAS_RE.test(haystack)) return CARROCERIAS_HINT;
  return cleanText(raw.conflict_note);
}

/** Claves de dedupe de un candidato: el enlace del proyecto cuenta como `platform_url` en proyectos abiertos. */
export function dedupeInput(c: Pick<SearchCandidate, 'name' | 'website' | 'kind' | 'source_url'>): DedupeCandidate {
  return { name: c.name, website: c.website, platform_url: c.kind === 'proyecto_abierto' ? c.source_url : null };
}

/** Un candidato crudo → candidato limpio, o null si se descarta (sin nombre o sin source_url http/https). */
export function normalizeCandidate(raw: unknown, fallbackKind: 'empresa' | 'proyecto_abierto' = 'empresa') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = cleanText(r.name, 200);
  const source_url = httpUrl(r.source_url);
  if (!name || !source_url) return null;
  const line = typeof r.service_line_id === 'number' ? r.service_line_id : Number.NaN;
  return {
    name,
    kind: pick(r.kind, ['empresa', 'proyecto_abierto'] as const, fallbackKind),
    country: cleanText(r.country, 80) ?? '',
    city: cleanText(r.city, 120),
    region: cleanText(r.region, 120),
    sector: cleanText(r.sector, 200),
    website: websiteUrl(r.website),
    email: corporateEmail(r.email),
    phone: phoneNumber(r.phone),
    contact_url: httpUrl(r.contact_url),
    source: pick(r.source, CANDIDATE_SOURCES, 'Otro'),
    source_url,
    signal: cleanText(r.signal) ?? '',
    recent_award: cleanText(r.recent_award),
    offer: cleanText(r.offer) ?? '',
    service_line_id: Number.isInteger(line) && line >= 1 && line <= 6 ? line : null,
    confidence: pick(r.confidence, CANDIDATE_CONFIDENCE, 'baja'),
    conflict_hint: conflictHint(r),
  };
}

/** Lista cruda del modelo (`input.candidates`) o null si la forma no sirve. */
export function extractRawCandidates(input: unknown): unknown[] | null {
  if (!input || typeof input !== 'object') return null;
  const list = (input as { candidates?: unknown }).candidates;
  return Array.isArray(list) ? list : null;
}

/**
 * Limpia, descarta, quita duplicados dentro de la respuesta (se deja el primero), marca duplicados contra la BD,
 * asigna `index` y corta a `maxResults`.
 */
export function postProcessCandidates(rawList: unknown[], opts: PostProcessOptions): SearchCandidate[] {
  const db = new DedupeIndex<ExistingAccount>();
  for (const e of opts.existing) db.add(e, e);
  const seen = new DedupeIndex<true>();

  const out: SearchCandidate[] = [];
  for (const raw of rawList) {
    if (out.length >= opts.maxResults) break;
    const c = normalizeCandidate(raw, opts.kind ?? 'empresa');
    if (!c) continue;
    const keys = dedupeInput(c);
    if (seen.find(keys, 1).length) continue;
    seen.add(keys, true);
    const dup = db.find(keys, 1)[0];
    out.push({
      index: out.length,
      ...c,
      duplicate: dup ? { id: dup.value.id, name: dup.value.name, reason: dup.reason } : null,
    });
  }
  return out;
}
