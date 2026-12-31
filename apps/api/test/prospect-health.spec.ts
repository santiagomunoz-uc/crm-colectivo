import {
  checkAccount,
  freelancerProjectId,
  freelancerSeoUrl,
  freelancerLookupUrl,
  HEALTH_RECHECK_DELAY_MS,
  HEALTH_USER_AGENT,
  HealthAccount,
  HealthDeps,
  planHealth,
} from '../src/cron/prospect-health';
import { secretMatches } from '../src/cron/cron.module';

type Reply = { status: number; body?: string; url?: string } | Error;

function res(r: { status: number; body?: string; url?: string }, requested: string): Response {
  const out = new Response(r.status === 204 ? null : (r.body ?? ''), { status: r.status });
  Object.defineProperty(out, 'url', { value: r.url ?? requested });
  return out;
}

/** fetch y DNS falsos: `routes[url]` es una respuesta o una lista (una por llamada). */
function deps(routes: Record<string, Reply | Reply[]>, dnsFail: Record<string, string | string[]> = {}) {
  let clock = 0;
  const calls: { url: string; init: RequestInit }[] = [];
  const dnsCalls: string[] = [];
  const slept: number[] = [];
  const take = <T>(v: T | T[]): T => (Array.isArray(v) ? (v.length > 1 ? v.shift()! : v[0]) : v);
  const d: HealthDeps = {
    fetch: async (url, init) => {
      calls.push({ url, init });
      const r = routes[url];
      if (r === undefined) throw new Error(`sin ruta ${url}`);
      const reply = take(r as Reply | Reply[]);
      if (reply instanceof Error) throw reply;
      return res(reply, url);
    },
    resolveHost: async (host) => {
      dnsCalls.push(host);
      const f = dnsFail[host];
      const code = f === undefined ? undefined : take(f as string | string[]);
      if (code && code !== 'ok') throw Object.assign(new Error(code), { code });
      return [{ address: '1.2.3.4', family: 4 }];
    },
    sleep: async (ms) => {
      slept.push(ms);
      clock += ms;
    },
    now: () => clock,
  };
  return { d, calls, dnsCalls, slept };
}

const acc = (over: Partial<HealthAccount>): HealthAccount => ({
  id: 'a1', name: 'Cuenta', kind: 'empresa', website: null, platform: null, platform_url: null, owner_id: null, ...over,
});
const timeout = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });

const FL_URL = 'https://www.freelancer.com/projects/mechanical-engineering/Diseno-soporte-CAD-38471234';
const FL_API = 'https://www.freelancer.com/api/projects/0.1/projects/38471234/';
const WK_URL = 'https://www.workana.com/job/diseno-de-pieza-en-solidworks';

describe('secreto del cron', () => {
  it('compara en tiempo constante y sin importar la longitud', () => {
    expect(secretMatches('abc123', 'abc123')).toBe(true);
    expect(secretMatches('abc124', 'abc123')).toBe(false);
    expect(secretMatches('', 'abc123')).toBe(false);
    expect(secretMatches('abc123-mucho-mas-largo', 'abc123')).toBe(false);
  });
});

describe('Freelancer.com', () => {
  const fl = acc({ kind: 'proyecto_abierto', platform: 'Freelancer.com', platform_url: FL_URL });

  it('id del proyecto desde la URL', () => {
    expect(freelancerProjectId(new URL(FL_URL))).toBe('38471234');
    expect(freelancerProjectId(new URL('https://www.freelancer.com/projects/38471234'))).toBe('38471234');
    expect(freelancerProjectId(new URL('https://www.freelancer.com/projects/cad/Diseno-soporte'))).toBeNull();
  });

  it.each([
    ['closed', 'inactivo'],
    ['frozen', 'inactivo'],
    ['deleted', 'inactivo'],
    ['active', 'activo'],
  ])('estado %s → %s, con la API pública y un User-Agent honesto', async (status, verdict) => {
    const h = deps({ [FL_API]: { status: 200, body: JSON.stringify({ status: 'success', result: { id: 38471234, status } }) } });
    const v = await checkAccount(fl, h.d);
    expect(v.verdict).toBe(verdict);
    if (v.verdict === 'inactivo') expect(v.motivo).toBe('El proyecto se cerró en Freelancer.com');
    expect((h.calls[0].init.headers as Record<string, string>)['User-Agent']).toBe(HEALTH_USER_AGENT);
  });

  it('404 → inactivo; sin id, 5xx, 429, cuerpo raro o tiempo agotado → sin dato', async () => {
    expect((await checkAccount(fl, deps({ [FL_API]: { status: 404 } }).d)).verdict).toBe('inactivo');
    expect((await checkAccount({ ...fl, platform_url: 'https://www.freelancer.com/u/sin-proyecto' }, deps({}).d)).verdict).toBe('sin_dato');
    for (const r of [{ status: 500 }, { status: 429 }, { status: 200, body: '<html>' }, { status: 200, body: '{"status":"success","result":{}}' }, timeout()]) {
      expect((await checkAccount(fl, deps({ [FL_API]: r }).d)).verdict).toBe('sin_dato');
    }
  });

  it('sin número: busca por seo_url y descarta solo si el proyecto aparece cerrado', async () => {
    const url = 'https://www.freelancer.com/projects/software-development/PHP-Stock-Invoicing-Module';
    const seo = 'software-development/PHP-Stock-Invoicing-Module';
    expect(freelancerSeoUrl(new URL(url))).toBe(seo);
    expect(freelancerSeoUrl(new URL('https://www.freelancer.com/u/alguien'))).toBeNull();
    const api = freelancerLookupUrl(seo);
    expect(api).toContain('seo_urls%5B%5D=software-development%2FPHP-Stock-Invoicing-Module');
    const one = (status: string, s = seo) => ({ status: 200, body: JSON.stringify({ status: 'success', result: { projects: [{ id: 1, status, seo_url: s }] } }) });
    const p = { ...fl, platform_url: url };
    expect((await checkAccount(p, deps({ [api]: one('closed') }).d)).verdict).toBe('inactivo');
    expect((await checkAccount(p, deps({ [api]: one('active') }).d)).verdict).toBe('activo');
    expect((await checkAccount(p, deps({ [api]: one('closed', 'otra/cosa') }).d)).verdict).toBe('sin_dato');
    expect((await checkAccount(p, deps({ [api]: { status: 200, body: '{"status":"success","result":{"projects":[]}}' } }).d)).verdict).toBe('sin_dato');
    expect((await checkAccount(p, deps({ [api]: { status: 403 } }).d)).verdict).toBe('sin_dato');
  });
});

describe('Workana', () => {
  const wk = acc({ kind: 'proyecto_abierto', platform: 'Workana', platform_url: WK_URL });

  it('404/410 → inactivo', async () => {
    for (const status of [404, 410]) expect((await checkAccount(wk, deps({ [WK_URL]: { status } }).d)).verdict).toBe('inactivo');
  });

  it('redirige al listado general de proyectos → inactivo', async () => {
    const v = await checkAccount(wk, deps({ [WK_URL]: { status: 200, body: '<h1>Proyectos</h1>', url: 'https://www.workana.com/jobs' } }).d);
    expect(v).toEqual({ verdict: 'inactivo', motivo: 'El proyecto ya no está disponible en Workana' });
  });

  it.each(['Este proyecto ya no está disponible', 'Este projeto não está mais disponível', 'This project is no longer available'])(
    'texto "%s" → inactivo',
    async (text) => {
      expect((await checkAccount(wk, deps({ [WK_URL]: { status: 200, body: `<p>${text}</p>` } }).d)).verdict).toBe('inactivo');
    },
  );

  it('proyecto abierto → activo', async () => {
    expect((await checkAccount(wk, deps({ [WK_URL]: { status: 200, body: '<h1>Diseño de pieza</h1><button>Enviar propuesta</button>' } }).d)).verdict).toBe('activo');
  });

  it('403 de Cloudflare, desafío con 200, 429, 5xx, tiempo agotado o error de red → sin dato (nunca descarta)', async () => {
    const replies: Reply[] = [
      { status: 403, body: 'Este proyecto ya no está disponible' },
      { status: 200, body: '<title>Just a moment...</title><script src="/cdn-cgi/challenge-platform/x"></script>' },
      { status: 429 },
      { status: 502 },
      timeout(),
      new TypeError('fetch failed'),
    ];
    for (const r of replies) expect((await checkAccount(wk, deps({ [WK_URL]: r }).d)).verdict).toBe('sin_dato');
  });
});

describe('otras plataformas y empresas', () => {
  it('otra plataforma: solo 404/410 cuentan', async () => {
    const other = acc({ kind: 'proyecto_abierto', platform_url: 'https://secop.gov.co/proceso/1' });
    expect((await checkAccount(other, deps({ 'https://secop.gov.co/proceso/1': { status: 410 } }).d)).verdict).toBe('inactivo');
    expect((await checkAccount(other, deps({ 'https://secop.gov.co/proceso/1': { status: 403 } }).d)).verdict).toBe('sin_dato');
    expect((await checkAccount(other, deps({ 'https://secop.gov.co/proceso/1': { status: 200, body: 'cerrado' } }).d)).verdict).toBe('activo');
  });

  it('empresa: NXDOMAIN o 404/410 en la portada → candidato; otros errores de DNS → sin dato; sin sitio → omitida', async () => {
    const e = acc({ website: 'taller.test/contacto' });
    expect(await checkAccount(e, deps({}, { 'taller.test': 'ENOTFOUND' }).d)).toMatchObject({ verdict: 'candidato', firma: 'nxdomain' });
    expect(await checkAccount(e, deps({ 'https://taller.test/': { status: 404 } }).d)).toMatchObject({ verdict: 'candidato', firma: 'http-404' });
    expect((await checkAccount(e, deps({}, { 'taller.test': 'EAI_AGAIN' }).d)).verdict).toBe('sin_dato');
    expect((await checkAccount(e, deps({ 'https://taller.test/': { status: 403 } }).d)).verdict).toBe('sin_dato');
    expect((await checkAccount(e, deps({ 'https://taller.test/': timeout() }).d)).verdict).toBe('sin_dato');
    expect((await checkAccount(e, deps({ 'https://taller.test/': { status: 200 } }).d)).verdict).toBe('activo');
    expect((await checkAccount(acc({ website: null }), deps({}).d)).verdict).toBe('omitido');
  });
});

describe('planHealth: segunda prueba de empresas', () => {
  const e1 = acc({ id: 'e1', website: 'https://muerta.test' });
  const e2 = acc({ id: 'e2', website: 'https://vuelve.test' });
  const e3 = acc({ id: 'e3', website: 'https://cambia.test' });
  const none = acc({ id: 'e4', website: null });

  it('vuelve a probar ~20 s después y solo descarta si falla igual', async () => {
    const h = deps(
      { 'https://vuelve.test/': [{ status: 404 }, { status: 200 }], 'https://cambia.test/': [{ status: 404 }, { status: 410 }] },
      { 'muerta.test': ['ENOTFOUND', 'ENOTFOUND'] },
    );
    const plan = await planHealth([e1, e2, e3, none], h.d);
    expect(h.slept).toEqual([HEALTH_RECHECK_DELAY_MS]);
    expect(plan.revisados).toBe(3);
    expect(plan.inactivos.map((i) => i.account.id)).toEqual(['e1']);
    expect(plan.inactivos[0].motivo).toBe('El dominio muerta.test ya no existe');
    expect(plan.sin_dato).toBe(2);
    expect(h.dnsCalls.filter((x) => x === 'muerta.test')).toHaveLength(2);
  });

  it('sin candidatos no espera; proyectos inactivos se descartan sin segunda prueba', async () => {
    const wk = acc({ id: 'w', kind: 'proyecto_abierto', platform_url: WK_URL });
    const h = deps({ [WK_URL]: { status: 404 }, 'https://vuelve.test/': { status: 200 } });
    const plan = await planHealth([wk, e2], h.d);
    expect(h.slept).toEqual([]);
    expect(plan).toMatchObject({ revisados: 2, sin_dato: 0 });
    expect(plan.inactivos.map((i) => i.account.id)).toEqual(['w']);
  });

  it('si no queda tiempo para la segunda prueba, la empresa queda sin dato', async () => {
    const h = deps({}, { 'muerta.test': 'ENOTFOUND' });
    const slow = { ...h.d, now: (() => { let t = 0; return () => (t += 40_000); })() };
    const plan = await planHealth([e1], slow);
    expect(plan.inactivos).toEqual([]);
    expect(plan.sin_dato).toBe(1);
  });
});
