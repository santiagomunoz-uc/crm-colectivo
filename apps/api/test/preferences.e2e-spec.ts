import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.factory';
import { ANTHROPIC_CLIENT } from '../src/ai/ai.constants';
import { AI_ENGINE } from '../src/ai/jobs/ai-engine';
import { AiJobsService } from '../src/ai/jobs/ai-jobs.service';
import { normalizeAiEngines } from '../src/preferences/ai-engines';
import { SUPABASE_CLIENT } from '../src/supabase/supabase.constants';
import { AUTH_IDS, FakeSupabase, makeFake, TOKENS } from './helpers/fake-supabase-accounts';

const ACC = '44444444-4444-4444-8444-000000000001';

describe('Preferencia de motor de IA (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  const auth = `Bearer ${TOKENS.SM}`;
  const server = () => app.getHttpServer();
  const get = () => request(server()).get('/api/me/ai-engines').set('Authorization', auth);
  const put = (body: object) => request(server()).put('/api/me/ai-engines').set('Authorization', auth).send(body);

  beforeEach(async () => {
    fake = makeFake({
      service_lines: [{ id: 1, name: 'Diseño mecánico y CAD', color: '#2A7F86' }],
      accounts: [
        {
          id: ACC, name: 'Metalmecánica Andina SAS', kind: 'empresa', status: 'frio', country: 'Colombia', city: 'Bogotá',
          sector: 'Estructuras metálicas', channel: 'whatsapp', language: 'es', service_line_id: 1, website: null, email: null, platform_url: null,
        },
      ],
      contacts: [],
      activities: [],
      ai_jobs: [],
      ai_workers: [],
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SUPABASE_CLIENT)
      .useValue(fake)
      .overrideProvider(ANTHROPIC_CLIENT)
      .useValue(null)
      .overrideProvider(AI_ENGINE)
      .useValue('cli')
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });
  afterEach(async () => app?.close());

  it('normalizeAiEngines: valores desconocidos vuelven a auto', () => {
    expect(normalizeAiEngines(undefined)).toEqual({ busqueda: 'auto', mensaje: 'auto' });
    expect(normalizeAiEngines({ busqueda: 'gemini', mensaje: 'rm -rf' })).toEqual({ busqueda: 'gemini', mensaje: 'auto' });
  });

  it('GET sin nada guardado → auto en los dos', async () => {
    const res = await get().expect(200);
    expect(res.body).toEqual({ busqueda: 'auto', mensaje: 'auto' });
  });

  it('exige sesión', async () => {
    await request(server()).get('/api/me/ai-engines').expect(401);
    await request(server()).put('/api/me/ai-engines').send({ busqueda: 'claude' }).expect(401);
  });

  it('PUT parcial: mezcla con lo guardado y no borra otras claves de user_metadata', async () => {
    fake.userMetadata.set(AUTH_IDS.SM, { full_name: 'Santiago', tema: 'oscuro', ai_engines: { busqueda: 'claude', mensaje: 'opencode' } });
    const res = await put({ mensaje: 'antigravity' }).expect(200);
    expect(res.body).toEqual({ busqueda: 'claude', mensaje: 'antigravity' });
    expect(fake.updateUserCalls).toEqual([
      { id: AUTH_IDS.SM, attrs: { user_metadata: { full_name: 'Santiago', tema: 'oscuro', ai_engines: { busqueda: 'claude', mensaje: 'antigravity' } } } },
    ]);
    expect((await get().expect(200)).body).toEqual({ busqueda: 'claude', mensaje: 'antigravity' });
  });

  it('valida estrictamente los valores', async () => {
    await put({ busqueda: 'chatgpt' }).expect(400);
    await put({ mensaje: 3 }).expect(400);
    await put({ busqueda: 'opencode-app' }).expect(400);
    expect(fake.updateUserCalls).toHaveLength(0);
  });

  it('usuario inexistente en Auth → 404; fallo de Auth → 503 sin guardar', async () => {
    fake.getUserByIdError = { message: 'User not found', status: 404 };
    await get().expect(404);
    fake.getUserByIdError = null;
    fake.updateUserError = { message: 'boom', status: 500 };
    const res = await put({ busqueda: 'claude' }).expect(503);
    expect(res.body.message).toBe('No se pudo leer o guardar tu preferencia. Intenta de nuevo.');
  });

  describe('al encolar', () => {
    const enqueueMessage = async () => {
      const res = await request(server()).post('/api/ai/message').set('Authorization', auth).send({ account_id: ACC, step: 'primer_contacto' }).expect(202);
      return fake.table('ai_jobs').find((j) => j.id === res.body.job_id)!;
    };

    it('agrega meta.engine solo si no es auto', async () => {
      expect((await enqueueMessage()).input.meta).not.toHaveProperty('engine');
      fake.userMetadata.set(AUTH_IDS.SM, { ai_engines: { busqueda: 'antigravity', mensaje: 'claude' } });
      expect((await enqueueMessage()).input.meta.engine).toBe('claude');
    });

    it('búsqueda usa su propia preferencia', async () => {
      fake.userMetadata.set(AUTH_IDS.SM, { ai_engines: { busqueda: 'antigravity', mensaje: 'auto' } });
      const jobs = app.get(AiJobsService);
      const out = await jobs.enqueue('busqueda', undefined, AUTH_IDS.SM, { system: 's', user: 'u', meta: { query: 'x' } });
      const row = fake.table('ai_jobs').find((j) => j.id === out.job_id)!;
      expect(row.input.meta).toEqual({ query: 'x', auth_user_id: AUTH_IDS.SM, engine: 'antigravity' });
      const msg = await jobs.enqueue('mensaje', undefined, AUTH_IDS.SM, { system: 's', user: 'u', meta: {} });
      expect(fake.table('ai_jobs').find((j) => j.id === msg.job_id)!.input.meta).not.toHaveProperty('engine');
    });

    it('si no se puede leer la preferencia, encola igual en automático', async () => {
      fake.getUserByIdError = new Error('red caída');
      const row = await enqueueMessage();
      expect(row.status).toBe('pendiente');
      expect(row.input.meta).not.toHaveProperty('engine');
      fake.getUserByIdError = { message: 'boom', status: 500 };
      expect((await enqueueMessage()).input.meta).not.toHaveProperty('engine');
    });
  });
});
