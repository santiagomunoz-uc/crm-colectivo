/**
 * Revisión de prospectos en frío: ¿sigue activo el proyecto o la empresa? Lógica pura con dependencias inyectables
 * (fetch, DNS, reloj) para probarla sin red. Solo las señales **definitivas** descartan; todo lo dudoso es "sin dato".
 */
import { promises as dns } from 'node:dns';

export const HEALTH_USER_AGENT = 'CRM-Colectivo-revision/1.0';
export const HEALTH_REQUEST_TIMEOUT_MS = 8_000;
export const HEALTH_CONCURRENCY = 6;
/** Pausa antes de volver a probar una empresa que falló (DNS o 404/410). */
export const HEALTH_RECHECK_DELAY_MS = 20_000;
/** Todo el trabajo termina antes de esto (Vercel corta la función a los 120 s). */
export const HEALTH_TOTAL_BUDGET_MS = 90_000;
/** No se empiezan revisiones nuevas de la primera pasada después de esto. */
export const HEALTH_FIRST_PASS_MS = 60_000;

export interface HealthAccount {
  id: string;
  name: string;
  kind: string | null;
  website: string | null;
  platform: string | null;
  platform_url: string | null;
  owner_id: string | null;
}

export type Verdict =
  | { verdict: 'activo' }
  | { verdict: 'sin_dato'; detalle: string }
  | { verdict: 'omitido' }
  | { verdict: 'inactivo'; motivo: string }
  /** Empresa: falló de forma definitiva una vez; se confirma con una segunda prueba. */
  | { verdict: 'candidato'; motivo: string; firma: string };

export interface HealthDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Resuelve el nombre (A/AAAA); lanza con `code` (ENOTFOUND = el dominio no existe). */
  resolveHost: (host: string) => Promise<unknown>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export const realHealthDeps = (): HealthDeps => ({
  fetch: (url, init) => fetch(url, init),
  resolveHost: (host) => dns.lookup(host, { all: true }),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
});

const sinDato = (detalle: string): Verdict => ({ verdict: 'sin_dato', detalle });

function parseUrl(raw: string | null | undefined): URL | null {
  const s = raw?.trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

const hostIs = (u: URL, domain: string) => u.hostname === domain || u.hostname.endsWith(`.${domain}`);

async function get(deps: HealthDeps, url: string, accept = 'text/html,application/json'): Promise<Response> {
  return deps.fetch(url, {
    method: 'GET',
    redirect: 'follow',
    headers: { 'User-Agent': HEALTH_USER_AGENT, Accept: accept },
    signal: AbortSignal.timeout(HEALTH_REQUEST_TIMEOUT_MS),
  });
}

/** Lee como mucho ~200 kB del cuerpo (las páginas de Workana son grandes; solo interesa el texto). */
async function readText(res: Response): Promise<string> {
  try {
    const t = await res.text();
    return t.slice(0, 200_000);
  } catch {
    return '';
  }
}

/** Páginas de desafío de Cloudflare u otro antibots: nunca cuentan como señal. */
export function isChallenge(status: number, text: string): boolean {
  if (status === 403 || status === 429 || status === 503) return true;
  return /cf-chl|challenge-platform|just a moment\.\.\.|attention required|cf-browser-verification|captcha/i.test(text);
}

// ───────────── Freelancer.com ─────────────

/** Id numérico del proyecto en la URL de Freelancer.com (…/projects/12345678 o …/slug-12345678), o null. */
export function freelancerProjectId(u: URL): string | null {
  const parts = u.pathname.split('/').filter(Boolean);
  for (const p of [...parts].reverse()) {
    const m = p.match(/(?:^|[-_])(\d{6,})$/);
    if (m) return m[1];
  }
  const q = u.searchParams.get('project_id') ?? u.searchParams.get('id');
  return q && /^\d{6,}$/.test(q) ? q : null;
}

const FREELANCER_CLOSED = new Set(['closed', 'frozen', 'deleted']);

/** Ruta pública del proyecto (categoría/slug) tal como la usa Freelancer.com en `seo_url`: /projects/<cat>/<slug>. */
export function freelancerSeoUrl(u: URL): string | null {
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts.length !== 3 || parts[0] !== 'projects') return null;
  return /^[\w.-]+$/.test(parts[1]) && /^[\w.-]+$/.test(parts[2]) ? `${parts[1]}/${parts[2]}` : null;
}

export const freelancerLookupUrl = (seo: string) =>
  `https://www.freelancer.com/api/projects/0.1/projects/?${new URLSearchParams({ 'seo_urls[]': seo }).toString()}`;

/** Sin número en la URL: busca el proyecto por su `seo_url`. No encontrarlo no prueba nada (sin dato). */
async function checkFreelancerBySeo(seo: string, deps: HealthDeps): Promise<Verdict> {
  const res = await get(deps, freelancerLookupUrl(seo), 'application/json');
  if (!res.ok) return sinDato(`Freelancer.com respondió ${res.status}`);
  let body: unknown;
  try {
    body = JSON.parse(await readText(res));
  } catch {
    return sinDato('Freelancer.com: respuesta ilegible');
  }
  const projects = (body as { result?: { projects?: unknown } } | null)?.result?.projects;
  const match = Array.isArray(projects)
    ? (projects as { seo_url?: unknown; status?: unknown }[]).find((p) => typeof p?.seo_url === 'string' && p.seo_url.toLowerCase() === seo.toLowerCase())
    : undefined;
  const status = typeof match?.status === 'string' ? match.status.toLowerCase() : null;
  if (!status) return sinDato('Freelancer.com: no se encontró el proyecto por su URL');
  if (FREELANCER_CLOSED.has(status)) return { verdict: 'inactivo', motivo: 'El proyecto se cerró en Freelancer.com' };
  return { verdict: 'activo' };
}

async function checkFreelancer(u: URL, deps: HealthDeps): Promise<Verdict> {
  const id = freelancerProjectId(u);
  if (!id) {
    const seo = freelancerSeoUrl(u);
    return seo ? checkFreelancerBySeo(seo, deps) : sinDato('Freelancer.com: la URL no identifica el proyecto');
  }
  const res = await get(deps, `https://www.freelancer.com/api/projects/0.1/projects/${id}/`, 'application/json');
  if (res.status === 404 || res.status === 410) return { verdict: 'inactivo', motivo: 'El proyecto ya no existe en Freelancer.com' };
  if (!res.ok) return sinDato(`Freelancer.com respondió ${res.status}`);
  let body: unknown;
  try {
    body = JSON.parse(await readText(res));
  } catch {
    return sinDato('Freelancer.com: respuesta ilegible');
  }
  const b = (body ?? {}) as { status?: unknown; error_code?: unknown; result?: { status?: unknown } | null };
  if (b.status === 'error' && typeof b.error_code === 'string' && /NOT_FOUND/i.test(b.error_code)) {
    return { verdict: 'inactivo', motivo: 'El proyecto ya no existe en Freelancer.com' };
  }
  const status = typeof b.result?.status === 'string' ? b.result.status.toLowerCase() : null;
  if (!status) return sinDato('Freelancer.com: la respuesta no trae el estado del proyecto');
  if (FREELANCER_CLOSED.has(status)) return { verdict: 'inactivo', motivo: 'El proyecto se cerró en Freelancer.com' };
  return { verdict: 'activo' };
}

// ───────────── Workana ─────────────

const WORKANA_GONE = [
  /este proyecto (ya )?no está disponible/i,
  /el proyecto (ya )?no está disponible/i,
  /este proyecto (fue|ha sido) (cerrado|cancelado|finalizado)/i,
  /este projeto (já )?não está (mais )?disponível/i,
  /o projeto (já )?não está (mais )?disponível/i,
  /este projeto (foi )?(fechado|encerrado|cancelado)/i,
  /this project is no longer available/i,
  /this project (has been|was) (closed|cancelled|canceled)/i,
];

/** Ruta de un proyecto de Workana: /job/<slug> (con o sin prefijo de idioma /pt, /en). */
const workanaJobPath = (path: string) => /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?job\/[^/]+/i.test(path);

async function checkWorkana(u: URL, deps: HealthDeps): Promise<Verdict> {
  const res = await get(deps, u.toString());
  if (res.status === 404 || res.status === 410) return { verdict: 'inactivo', motivo: 'El proyecto ya no está disponible en Workana' };
  const text = await readText(res);
  if (isChallenge(res.status, text)) return sinDato(`Workana no dejó revisar (${res.status})`);
  if (!res.ok) return sinDato(`Workana respondió ${res.status}`);
  const final = parseUrl(res.url || u.toString());
  if (workanaJobPath(u.pathname) && final && hostIs(final, 'workana.com') && !workanaJobPath(final.pathname) && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?jobs\/?$/i.test(final.pathname)) {
    return { verdict: 'inactivo', motivo: 'El proyecto ya no está disponible en Workana' };
  }
  if (WORKANA_GONE.some((re) => re.test(text))) return { verdict: 'inactivo', motivo: 'El proyecto ya no está disponible en Workana' };
  return { verdict: 'activo' };
}

// ───────────── Otras plataformas ─────────────

async function checkOtherPlatform(u: URL, deps: HealthDeps): Promise<Verdict> {
  const res = await get(deps, u.toString());
  if (res.status === 404 || res.status === 410) return { verdict: 'inactivo', motivo: `La publicación ya no existe en ${u.hostname} (HTTP ${res.status})` };
  return res.ok ? { verdict: 'activo' } : sinDato(`${u.hostname} respondió ${res.status}`);
}

// ───────────── Empresas ─────────────

async function checkCompany(u: URL, deps: HealthDeps): Promise<Verdict> {
  try {
    await deps.resolveHost(u.hostname);
  } catch (e) {
    const code = (e as { code?: unknown })?.code;
    if (code === 'ENOTFOUND') return { verdict: 'candidato', motivo: `El dominio ${u.hostname} ya no existe`, firma: 'nxdomain' };
    return sinDato(`DNS sin respuesta clara (${typeof code === 'string' ? code : 'error'})`);
  }
  const res = await get(deps, `${u.origin}/`);
  if (res.status === 404 || res.status === 410) {
    return { verdict: 'candidato', motivo: `El sitio web ${u.hostname} responde ${res.status} en la página principal`, firma: `http-${res.status}` };
  }
  return res.ok || (res.status >= 300 && res.status < 400) ? { verdict: 'activo' } : sinDato(`${u.hostname} respondió ${res.status}`);
}

/** Revisa una cuenta. Nunca lanza: tiempos agotados y errores de red → sin dato. */
export async function checkAccount(a: HealthAccount, deps: HealthDeps): Promise<Verdict> {
  try {
    if (a.kind === 'proyecto_abierto') {
      const u = parseUrl(a.platform_url);
      if (!u) return sinDato('Sin URL de la plataforma');
      const platform = (a.platform ?? '').toLowerCase();
      if (hostIs(u, 'freelancer.com') || platform.includes('freelancer')) {
        return hostIs(u, 'freelancer.com') ? await checkFreelancer(u, deps) : sinDato('Freelancer.com: la URL no es de freelancer.com');
      }
      if (hostIs(u, 'workana.com')) return await checkWorkana(u, deps);
      return await checkOtherPlatform(u, deps);
    }
    const site = parseUrl(a.website);
    if (!site) return { verdict: 'omitido' };
    return await checkCompany(site, deps);
  } catch (e) {
    const name = (e as { name?: unknown })?.name;
    return sinDato(name === 'TimeoutError' || name === 'AbortError' ? 'Tiempo agotado' : 'Error de red');
  }
}

/** Ejecuta `fn` sobre `items` con `limit` a la vez; deja de empezar nuevos cuando `stop()` es verdadero. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>, stop: () => boolean = () => false): Promise<(R | undefined)[]> {
  const out: (R | undefined)[] = new Array(items.length).fill(undefined);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !stop()) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export interface HealthPlan {
  revisados: number;
  inactivos: { account: HealthAccount; motivo: string }[];
  sin_dato: number;
}

/**
 * Primera pasada con concurrencia; las empresas candidatas se vuelven a probar una vez ~20 s después y solo se descartan si
 * fallan igual. Si no queda tiempo para la segunda prueba, quedan como sin dato.
 */
export async function planHealth(accounts: HealthAccount[], deps: HealthDeps): Promise<HealthPlan> {
  const started = deps.now();
  const elapsed = () => deps.now() - started;
  const candidateAt = new Map<string, number>();
  const first = await pool(
    accounts,
    HEALTH_CONCURRENCY,
    async (a) => {
      const v = await checkAccount(a, deps);
      if (v.verdict === 'candidato') candidateAt.set(a.id, deps.now());
      return v;
    },
    () => elapsed() > HEALTH_FIRST_PASS_MS,
  );

  const plan: HealthPlan = { revisados: 0, inactivos: [], sin_dato: 0 };
  const candidates: { account: HealthAccount; v: Extract<Verdict, { verdict: 'candidato' }> }[] = [];
  first.forEach((v, i) => {
    if (!v || v.verdict === 'omitido') return;
    plan.revisados++;
    if (v.verdict === 'inactivo') plan.inactivos.push({ account: accounts[i], motivo: v.motivo });
    else if (v.verdict === 'sin_dato') plan.sin_dato++;
    else if (v.verdict === 'candidato') candidates.push({ account: accounts[i], v });
  });
  if (!candidates.length) return plan;

  const earliest = Math.min(...candidates.map((c) => candidateAt.get(c.account.id) ?? started));
  const wait = Math.max(0, earliest + HEALTH_RECHECK_DELAY_MS - deps.now());
  // Una segunda prueba tarda como mucho dos peticiones (DNS + página) por tanda de 6.
  const batches = Math.ceil(candidates.length / HEALTH_CONCURRENCY);
  if (elapsed() + wait + batches * HEALTH_REQUEST_TIMEOUT_MS * 2 > HEALTH_TOTAL_BUDGET_MS) {
    plan.sin_dato += candidates.length;
    return plan;
  }
  if (wait > 0) await deps.sleep(wait);
  const again = await pool(candidates, HEALTH_CONCURRENCY, (c) => checkAccount(c.account, deps));
  candidates.forEach((c, i) => {
    const v = again[i];
    if (v?.verdict === 'candidato' && v.firma === c.v.firma) plan.inactivos.push({ account: c.account, motivo: c.v.motivo });
    else plan.sin_dato++;
  });
  return plan;
}
