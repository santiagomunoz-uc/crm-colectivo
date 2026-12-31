import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.factory';
import { HEALTH_DEPS } from '../src/cron/cron.module';
import { HealthDeps } from '../src/cron/prospect-health';
import { SUPABASE_CLIENT } from '../src/supabase/supabase.constants';
import { FakeSupabase, makeFake } from './helpers/fake-supabase-accounts';

const SECRET = 'secreto-de-prueba-cron-123';
const WK = 'https://www.workana.com/job/cerrado';
const id = (n: number) => `66666666-6666-4666-8666-00000000000${n}`;

describe('POST /api/cron/prospect-health (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  let fetched: string[];
  const prevSecret = process.env.CRON_SECRET;

  async function start(secret: string | undefined) {
    process.env.CRON_SECRET = secret ?? '';
    fetched = [];
    fake = makeFake({
      accounts: [
        { id: id(1), name: 'Proyecto cerrado', kind: 'proyecto_abierto', status: 'frio', platform: 'Workana', platform_url: WK, website: null, owner_id: null },
        { id: id(2), name: 'Empresa viva', kind: 'empresa', status: 'frio', platform: null, platform_url: null, website: 'https://viva.test', owner_id: null },
        { id: id(3), name: 'Bloqueada por Cloudflare', kind: 'empresa', status: 'frio', platform: null, platform_url: null, website: 'https://bloqueada.test', owner_id: null },
        { id: id(4), name: 'Ya contactada', kind: 'proyecto_abierto', status: 'contactado', platform: 'Workana', platform_url: WK, website: null, owner_id: null },
        { id: id(5), name: 'Sin sitio', kind: 'empresa', status: 'frio', platform: null, platform_url: null, website: null, owner_id: null },
      ],
      activities: [],
    });
    const deps: HealthDeps = {
      fetch: async (url) => {
        fetched.push(url);
        if (url === WK) return new Response('', { status: 404 });
        if (url === 'https://bloqueada.test/') return new Response('Just a moment...', { status: 403 });
        return new Response('<h1>ok</h1>', { status: 200 });
      },
      resolveHost: async () => [],
      sleep: async () => undefined,
      now: () => 0,
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SUPABASE_CLIENT)
      .useValue(fake)
      .overrideProvider(HEALTH_DEPS)
      .useValue(deps)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  }

  afterEach(async () => app?.close());
  afterAll(() => {
    if (prevSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevSecret;
  });

  const post = (auth?: string) => {
    const r = request(app.getHttpServer()).post('/api/cron/prospect-health');
    return auth ? r.set('Authorization', auth) : r;
  };

  it('sin CRON_SECRET configurado → 503 y no revisa nada', async () => {
    await start(undefined);
    await post(`Bearer ${SECRET}`).expect(503);
    expect(fetched).toEqual([]);
  });

  it('secreto ausente o incorrecto → 401 (el token de un integrante tampoco sirve)', async () => {
    await start(SECRET);
    await post().expect(401);
    await post(`Bearer ${SECRET}x`).expect(401);
    await post('Bearer token-sm').expect(401);
    expect(fetched).toEqual([]);
  });

  it('descarta solo lo definitivo, con el mismo cambio de estado manual, y no escribe nada más', async () => {
    await start(SECRET);
    const res = await post(`Bearer ${SECRET}`).expect(200);
    expect(res.body).toEqual({
      revisados: 3,
      descartados: [{ id: id(1), name: 'Proyecto cerrado', motivo: 'El proyecto ya no está disponible en Workana' }],
      sin_dato: 1,
      duracion_ms: expect.any(Number),
    });
    const rows = fake.table('accounts');
    expect(rows.find((a) => a.id === id(1))!.status).toBe('descartado');
    expect(rows.filter((a) => a.id !== id(1)).map((a) => a.status)).toEqual(['frio', 'frio', 'contactado', 'frio']);
    expect(fake.table('activities')).toEqual([
      expect.objectContaining({
        account_id: id(1), type: 'cambio_estado', from_status: 'frio', to_status: 'descartado', member_id: null,
        summary: 'Revisión automática: El proyecto ya no está disponible en Workana',
      }),
    ]);
    // Solo se leen cuentas en frío (la contactada con la misma URL no se pide).
    expect(fetched.filter((u) => u === WK)).toHaveLength(1);
  });
});
