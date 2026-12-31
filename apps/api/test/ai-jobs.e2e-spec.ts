import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.factory';
import { ANTHROPIC_CLIENT } from '../src/ai/ai.constants';
import { AI_ENGINE, AiEngine, resolveEngine } from '../src/ai/jobs/ai-engine';
import { SYSTEM_PROMPT } from '../src/ai/prompt';
import { SEARCH_SYSTEM_PROMPT } from '../src/prospecting/search/search.prompt';
import { SUPABASE_CLIENT } from '../src/supabase/supabase.constants';
import { FakeSupabase, makeFake, MEMBER_IDS, Row, TOKENS } from './helpers/fake-supabase-accounts';

const ACC = '44444444-4444-4444-8444-000000000001';
const EXISTING = '44444444-4444-4444-8444-000000000009';
const OTHER_JOB = '55555555-5555-4555-8555-000000000001';

/** Cliente falso de la Claude API: con motor `cli` nunca debe llamarse. */
function makeClaude() {
  const create = jest.fn();
  return { create, client: { beta: { messages: { create } } } };
}

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function seed(usageToday = 0): Record<string, Row[]> {
  const now = new Date().toISOString();
  return {
    service_lines: [{ id: 1, name: 'Diseño mecánico y CAD', color: '#2A7F86' }],
    accounts: [
      {
        id: ACC, name: 'Metalmecánica Andina SAS', kind: 'empresa', status: 'frio', country: 'Colombia', city: 'Bogotá',
        sector: 'Estructuras metálicas', channel: 'whatsapp', language: 'es', service_line_id: 1, website: null, email: null, platform_url: null,
      },
      { id: EXISTING, name: 'Taller Existente Ltda', status: 'frio', website: 'https://existente.test', email: null, platform_url: null },
    ],
    contacts: [],
    activities: [],
    ai_usage: Array.from({ length: usageToday }, (_, i) => ({ id: `u${i}`, member_id: MEMBER_IDS.SM, kind: 'busqueda', query: 'x', results: 1, created_at: now })),
    ai_jobs: [
      { id: OTHER_JOB, kind: 'mensaje', status: 'listo', member_id: MEMBER_IDS.JP, input: { system: 's', user: 'u', meta: {} }, result: { subject: null, body: 'x', missing: [] }, error: null, worker_id: null, created_at: now, started_at: now, finished_at: now },
    ],
    ai_workers: [],
  };
}

const candidate = (over: Record<string, unknown> = {}) => ({
  name: 'Metalmecánica Nueva SAS', kind: 'empresa', country: 'Colombia', city: 'Bogotá', region: 'Cundinamarca',
  sector: 'Estructuras metálicas', website: 'https://nueva.test', source: 'SECOP II', source_url: 'https://www.secop.gov.co/proceso/1',
  signal: 'Ganó contrato de puentes', recent_award: null, offer: 'Planos de taller', service_line_id: 1, confidence: 'alta', conflict_note: null,
  ...over,
});

describe('Motor de IA por CLI (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  let claude: ReturnType<typeof makeClaude>;
  const auth = `Bearer ${TOKENS.SM}`;
  const server = () => app.getHttpServer();
  const getJob = (id: string) => request(server()).get(`/api/ai/jobs/${id}`).set('Authorization', auth);
  const job = (id: string) => fake.table('ai_jobs').find((j) => j.id === id)!;

  async function start(engine: AiEngine, client: unknown = null, usageToday = 0) {
    fake = makeFake(seed(usageToday));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SUPABASE_CLIENT)
      .useValue(fake)
      .overrideProvider(ANTHROPIC_CLIENT)
      .useValue(client)
      .overrideProvider(AI_ENGINE)
      .useValue(engine)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  }

  beforeEach(async () => {
    claude = makeClaude();
    await start('cli', claude.client);
  });
  afterEach(async () => app?.close());

  describe('selección del motor', () => {
    it.each([
      ['cli', 'clave', 'cli'],
      ['API', undefined, 'api'],
      [undefined, 'sk-x', 'api'],
      [undefined, undefined, 'cli'],
      ['', '  ', 'cli'],
      ['otro', 'sk-x', 'api'],
    ])('AI_ENGINE=%p clave=%p → %p', (raw, key, expected) => {
      expect(resolveEngine(raw as string | undefined, key as string | undefined)).toBe(expected);
    });
  });

  describe('POST /api/ai/message', () => {
    const post = (body: object) => request(server()).post('/api/ai/message').set('Authorization', auth).send(body);

    it('encola: 202, fila en ai_jobs con el prompt y la instrucción JSON, sin llamar a la API', async () => {
      const res = await post({ account_id: ACC, step: 'seguimiento_1' }).expect(202);
      expect(res.body).toEqual({ job_id: expect.any(String), status: 'pendiente', engine: 'cli' });
      expect(claude.create).not.toHaveBeenCalled();

      const row = job(res.body.job_id);
      expect(row).toMatchObject({ kind: 'mensaje', status: 'pendiente', member_id: MEMBER_IDS.SM });
      expect(row.input.system).toBe(SYSTEM_PROMPT);
      expect(row.input.user).toContain('Metalmecánica Andina SAS');
      expect(row.input.user).toMatch(/Responde SOLO con un objeto JSON[\s\S]*"subject"[\s\S]*"body"[\s\S]*"missing"/);
      expect(row.input.meta).toEqual({ account_id: ACC, channel: 'whatsapp', language: 'es', step: 'seguimiento_1', auth_user_id: expect.any(String) });
    });

    it('misma validación: 400 y 404 sin encolar', async () => {
      await post({ account_id: 'no-uuid', step: 'primer_contacto' }).expect(400);
      await post({ account_id: '99999999-9999-4999-8999-999999999999', step: 'primer_contacto' }).expect(404);
      expect(fake.table('ai_jobs')).toHaveLength(1);
    });

    it('con motor api y sin clave sigue respondiendo 503', async () => {
      await app.close();
      await start('api', null);
      const res = await post({ account_id: ACC, step: 'primer_contacto' }).expect(503);
      expect(res.body.message).toBe('El generador con IA no está configurado');
    });
  });

  describe('GET /api/ai/jobs/:id', () => {
    async function enqueueMessage(body: object = { account_id: ACC, step: 'primer_contacto' }) {
      const res = await request(server()).post('/api/ai/message').set('Authorization', auth).send(body).expect(202);
      return res.body.job_id as string;
    }

    it('pendiente: forma del contrato y result null', async () => {
      const id = await enqueueMessage();
      const res = await getJob(id).expect(200);
      expect(res.body).toEqual({
        id, kind: 'mensaje', status: 'pendiente', created_at: expect.any(String),
        started_at: null, finished_at: null, error: null, result: null,
      });
    });

    it('sin token → 401; de otro integrante, inexistente o id inválido → 404', async () => {
      await request(server()).get(`/api/ai/jobs/${OTHER_JOB}`).expect(401);
      await getJob(OTHER_JOB).expect(404);
      await getJob('99999999-9999-4999-8999-999999999999').expect(404);
      await getJob('no-es-uuid').expect(404);
    });

    it('listo (mensaje): posprocesa como la respuesta síncrona y usa el motor del worker como modelo', async () => {
      const id = await enqueueMessage();
      fake.table('ai_workers').push({ id: 'pc-sm', engine: 'claude', host: 'PC', last_seen_at: new Date().toISOString() });
      Object.assign(job(id), {
        status: 'listo', worker_id: 'pc-sm', started_at: ago(5000), finished_at: ago(1000),
        result: { subject: 'No va en WhatsApp', body: '  Hola, [nombre]. Soy Santiago.  ', missing: ['[cargo]'] },
      });
      const res = await getJob(id).expect(200);
      expect(res.body.status).toBe('listo');
      expect(res.body.result).toEqual({
        subject: null, body: 'Hola, [nombre]. Soy Santiago.', language: 'es', channel: 'whatsapp', step: 'primer_contacto',
        missing: ['[cargo]', '[nombre]'], model: 'claude',
      });
    });

    it('listo (mensaje, correo): conserva el asunto; sin worker conocido el modelo es "cli"', async () => {
      const id = await enqueueMessage({ account_id: ACC, step: 'primer_contacto', channel: 'correo', language: 'en' });
      Object.assign(job(id), { status: 'listo', result: { subject: 'Hello', body: 'Hi there', missing: [] } });
      const res = await getJob(id).expect(200);
      expect(res.body.result).toMatchObject({ subject: 'Hello', channel: 'correo', language: 'en', model: 'cli', missing: [] });
    });

    it.each([[{ body: '' }], [{ text: 'hola' }], [['x']], ['texto suelto'], [null]])(
      'listo con resultado ilegible %p → error persistido',
      async (result) => {
        const id = await enqueueMessage();
        Object.assign(job(id), { status: 'listo', result, finished_at: ago(1000) });
        const res = await getJob(id).expect(200);
        expect(res.body).toMatchObject({ status: 'error', error: 'La IA devolvió una respuesta que no se pudo leer; intenta de nuevo', result: null });
        expect(job(id)).toMatchObject({ status: 'error', error: 'La IA devolvió una respuesta que no se pudo leer; intenta de nuevo' });
      },
    );

    it('vence: pendiente > 3 min y en_proceso > 8 min; no antes', async () => {
      const expired = 'El motor de IA no respondió. Revisa que el worker esté encendido.';
      const a = await enqueueMessage();
      job(a).created_at = ago(3 * 60_000 + 1000);
      const b = await enqueueMessage();
      Object.assign(job(b), { status: 'en_proceso', created_at: ago(10 * 60_000), started_at: ago(8 * 60_000 + 1000) });
      const c = await enqueueMessage();
      // 7 min en proceso (búsqueda larga con varios motores): todavía no vence.
      Object.assign(job(c), { status: 'en_proceso', created_at: ago(10 * 60_000), started_at: ago(7 * 60_000) });
      const d = await enqueueMessage();
      job(d).created_at = ago(2 * 60_000);

      for (const id of [a, b]) {
        const res = await getJob(id).expect(200);
        expect(res.body).toMatchObject({ status: 'vencido', error: expired, finished_at: expect.any(String) });
        expect(job(id)).toMatchObject({ status: 'vencido', error: expired });
      }
      expect((await getJob(c).expect(200)).body.status).toBe('en_proceso');
      expect((await getJob(d).expect(200)).body.status).toBe('pendiente');
    });

    it('error del worker: se devuelve tal cual', async () => {
      const id = await enqueueMessage();
      Object.assign(job(id), { status: 'error', error: 'El CLI tardó demasiado', finished_at: ago(1) });
      const res = await getJob(id).expect(200);
      expect(res.body).toMatchObject({ status: 'error', error: 'El CLI tardó demasiado', result: null });
    });
  });

  describe('POST /api/prospecting/search', () => {
    const BODY = { query: 'metalmecánicas con contratos de puentes' };
    const post = (body: object) => request(server()).post('/api/prospecting/search').set('Authorization', auth).send(body);

    it('encola: 202, cuota contada al encolar (results null) y prompt con búsqueda web y esquema', async () => {
      const res = await post({ ...BODY, region: 'Colombia', kind: 'empresa', max_results: 5 }).expect(202);
      expect(res.body).toEqual({ job_id: expect.any(String), status: 'pendiente', engine: 'cli' });
      expect(claude.create).not.toHaveBeenCalled();

      const usage = fake.table('ai_usage');
      expect(usage).toHaveLength(1);
      expect(usage[0]).toMatchObject({ member_id: MEMBER_IDS.SM, kind: 'busqueda', query: BODY.query, results: null });

      const row = job(res.body.job_id);
      expect(row).toMatchObject({ kind: 'busqueda', status: 'pendiente', member_id: MEMBER_IDS.SM });
      expect(row.input.system).toBe(SEARCH_SYSTEM_PROMPT);
      expect(row.input.user).toContain(`Consulta: ${BODY.query}`);
      expect(row.input.user).toContain('WebSearch');
      expect(row.input.user).toContain('source_url');
      expect(row.input.user).toMatch(/Responde SOLO con un objeto JSON[\s\S]*"candidates"/);
      expect(row.input.meta).toMatchObject({
        query: BODY.query, max_results: 5, filters: { region: 'Colombia', kind: 'empresa', service_line_id: null },
      });

      const q = await request(server()).get('/api/prospecting/search/quota').set('Authorization', auth).expect(200);
      expect(q.body).toEqual({ limit: 10, used: 1, remaining_today: 9 });
    });

    it('límite diario alcanzado → 429 sin encolar', async () => {
      await app.close();
      await start('cli', null, 10);
      const res = await post(BODY).expect(429);
      expect(res.body.message).toBe('Llegaste al límite de 10 búsquedas por hoy');
      expect(fake.table('ai_jobs')).toHaveLength(1);
    });

    it('400 sin encolar ni contar', async () => {
      await post({ query: 'corta' }).expect(400);
      expect(fake.table('ai_usage')).toHaveLength(0);
    });

    it('listo (búsqueda): limpia, descarta, marca duplicados contra la BD y calcula remaining_today', async () => {
      const res = await post({ ...BODY, max_results: 5 }).expect(202);
      const id = res.body.job_id;
      fake.table('ai_workers').push({ id: 'pc-sm', engine: 'opencode', host: 'PC', last_seen_at: new Date().toISOString() });
      Object.assign(job(id), {
        status: 'listo', worker_id: 'pc-sm',
        result: {
          candidates: [
            candidate(),
            candidate({ name: 'Sin enlace', source_url: 'no-url' }),
            candidate({ name: 'METALMECANICA NUEVA S.A.S.', website: null }),
            candidate({ name: 'Taller Existente', website: null, source: 'Directorio', source_url: 'https://dir.test/te' }),
            candidate({ name: 'Carrocerías El Sol', website: 'https://sol.test', source_url: 'https://dir.test/sol' }),
          ],
        },
      });
      const out = await getJob(id).expect(200);
      expect(out.body.status).toBe('listo');
      expect(out.body.result).toMatchObject({ query: BODY.query, model: 'opencode', searches_used: 0, remaining_today: 9 });
      const cands = out.body.result.candidates;
      expect(cands.map((c: any) => [c.index, c.name])).toEqual([
        [0, 'Metalmecánica Nueva SAS'],
        [1, 'Taller Existente'],
        [2, 'Carrocerías El Sol'],
      ]);
      expect(cands[0].duplicate).toBeNull();
      expect(cands[1].duplicate).toEqual({ id: EXISTING, name: 'Taller Existente Ltda', reason: 'nombre' });
      expect(cands[2].conflict_hint).toMatch(/Juan Pablo/);
    });

    it('listo sin lista de candidatos → error ilegible', async () => {
      const res = await post(BODY).expect(202);
      Object.assign(job(res.body.job_id), { status: 'listo', result: { results: [] } });
      const out = await getJob(res.body.job_id).expect(200);
      expect(out.body).toMatchObject({ status: 'error', error: 'La IA devolvió una respuesta que no se pudo leer; intenta de nuevo' });
    });
  });

  describe('GET /api/ai/engine', () => {
    const getEngine = () => request(server()).get('/api/ai/engine').set('Authorization', auth);

    it('cli sin workers → offline', async () => {
      expect((await getEngine().expect(200)).body).toEqual({ engine: 'cli', online: false, workers: [] });
    });

    it('cli: en línea si algún worker se vio hace < 60 s', async () => {
      fake.table('ai_workers').push(
        { id: 'pc-viejo', engine: 'claude', host: 'A', version: '1', last_seen_at: ago(5 * 60_000) },
        { id: 'pc-sm', engine: 'claude', host: 'B', version: '1', last_seen_at: ago(10_000) },
      );
      const res = await getEngine().expect(200);
      expect(res.body.engine).toBe('cli');
      expect(res.body.online).toBe(true);
      expect(res.body.workers.map((w: any) => w.id)).toEqual(['pc-sm', 'pc-viejo']);
      expect(res.body.workers[0]).toEqual({ id: 'pc-sm', engine: 'claude', host: 'B', last_seen_at: expect.any(String) });

      fake.table('ai_workers').splice(1, 1);
      expect((await getEngine().expect(200)).body.online).toBe(false);
    });

    it('api: en línea si hay clave', async () => {
      await app.close();
      await start('api', claude.client);
      expect((await getEngine().expect(200)).body).toMatchObject({ engine: 'api', online: true });
      await app.close();
      await start('api', null);
      expect((await getEngine().expect(200)).body).toMatchObject({ engine: 'api', online: false });
    });

    it('sin token → 401', async () => {
      await request(server()).get('/api/ai/engine').expect(401);
    });
  });
});
