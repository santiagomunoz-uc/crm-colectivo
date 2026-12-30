import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { buildApp } from './helpers/app-accounts';
import { FakeSupabase, makeFake, MEMBER_IDS, Row, TOKENS } from './helpers/fake-supabase-accounts';

const NOW = new Date('2026-12-22T15:00:00.000Z');
const ACC = '11111111-1111-4111-8111-000000000001';
const PRJ = '33333333-3333-4333-8333-000000000001';
const OLD = '2026-12-01T00:00:00.000Z';

describe('Actividades (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  const post = (body: object, token: string = TOKENS.SM) =>
    request(app.getHttpServer()).post('/api/activities').set('Authorization', `Bearer ${token}`).send(body);
  const get = (qs = '') => request(app.getHttpServer()).get(`/api/activities${qs}`).set('Authorization', `Bearer ${TOKENS.SM}`);
  const account = () => fake.table('accounts').find((a) => a.id === ACC)!;

  beforeAll(() => {
    jest.useFakeTimers({
      now: NOW,
      doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'],
    });
  });
  afterAll(() => jest.useRealTimers());

  beforeEach(async () => {
    fake = makeFake({
      accounts: [{ id: ACC, name: 'Taller', status: 'contactado', last_contact_at: OLD }],
      projects: [{ id: PRJ, name: 'Proyecto', account_id: ACC }],
    });
    app = await buildApp(fake);
  });
  afterEach(() => app.close());

  it.each(['mensaje', 'llamada', 'correo'])('%s en cuenta → actualiza last_contact_at = occurred_at (ahora)', async (type) => {
    const res = await post({ account_id: ACC, type, summary: 'Hola', channel: 'whatsapp' }).expect(201);
    expect(res.body).toMatchObject({ account_id: ACC, type, summary: 'Hola', occurred_at: NOW.toISOString() });
    expect(res.body.member.code).toBe('SM');
    expect(account().last_contact_at).toBe(NOW.toISOString());
    const upd = fake.calls('accounts', 'update');
    expect(upd).toHaveLength(1);
    expect(upd[0].payload).toEqual({ last_contact_at: NOW.toISOString() });
    expect(upd[0].filters).toEqual([{ kind: 'eq', col: 'id', value: ACC, arg: undefined }]);
  });

  it('usa occurred_at enviado para last_contact_at', async () => {
    await post({ account_id: ACC, type: 'llamada', summary: 'x', occurred_at: '2026-12-20T14:00:00.000Z' }).expect(201);
    expect(account().last_contact_at).toBe('2026-12-20T14:00:00.000Z');
  });

  it('una actividad con fecha anterior al último contacto NO lo hace retroceder', async () => {
    fake.table('accounts')[0].last_contact_at = '2026-12-21T14:00:00.000Z';
    await post({ account_id: ACC, type: 'llamada', summary: 'x', occurred_at: '2026-12-15T14:00:00.000Z' }).expect(201);
    expect(account().last_contact_at).toBe('2026-12-21T14:00:00.000Z');
    expect(fake.calls('accounts', 'update')).toHaveLength(0);
  });

  it.each(['reunion', 'nota', 'cambio_estado', 'propuesta'])('%s NO toca last_contact_at', async (type) => {
    await post({ account_id: ACC, type, summary: 'x' }).expect(201);
    expect(account().last_contact_at).toBe(OLD);
    expect(fake.calls('accounts', 'update')).toHaveLength(0);
  });

  it('actividad de proyecto (sin account_id) no toca cuentas', async () => {
    const res = await post({ project_id: PRJ, type: 'mensaje', summary: 'x' }).expect(201);
    expect(res.body.project_id).toBe(PRJ);
    expect(fake.calls('accounts')).toHaveLength(0);
  });

  it('member_id por defecto = integrante del usuario actual', async () => {
    await post({ account_id: ACC, type: 'nota', summary: 'x' }).expect(201);
    expect(fake.calls('activities', 'insert')[0].payload.member_id).toBe(MEMBER_IDS.SM);
  });

  it('member_id explícito (UUID del seed) se respeta', async () => {
    await post({ account_id: ACC, type: 'nota', summary: 'x', member_id: MEMBER_IDS.SO }).expect(201);
    expect(fake.calls('activities', 'insert')[0].payload.member_id).toBe(MEMBER_IDS.SO);
  });

  it('usuario vinculado en el primer acceso por correo queda como autor', async () => {
    await post({ account_id: ACC, type: 'nota', summary: 'x' }, TOKENS.JP_UNLINKED).expect(201);
    expect(fake.calls('activities', 'insert')[0].payload.member_id).toBe(MEMBER_IDS.JP);
  });

  it('whitelist: campos desconocidos no llegan a la BD', async () => {
    await post({ account_id: ACC, type: 'nota', summary: 'x', id: ACC, from_status: 'ganado' }).expect(201);
    const p = fake.calls('activities', 'insert')[0].payload;
    expect(p).not.toHaveProperty('id');
    expect(p).not.toHaveProperty('from_status');
  });

  it.each([
    [{ type: 'nota' }],
    [{ type: 'nota', summary: '' }],
    [{ type: 'visita', summary: 'x' }],
    [{ type: 'nota', summary: 'x', channel: 'fax' }],
    [{ type: 'nota', summary: 'x', account_id: 'abc' }],
    [{ type: 'nota', summary: 'x', member_id: 'SM' }],
    [{ type: 'nota', summary: 'x', occurred_at: 'ayer' }],
  ])('body inválido %j → 400', async (body) => {
    await post(body).expect(400);
    expect(fake.calls('activities', 'insert')).toHaveLength(0);
  });

  it('FK inexistente (23503) → 400 y no actualiza la cuenta', async () => {
    fake.fail({ table: 'activities', op: 'insert', error: { code: '23503', message: 'fk' } });
    await post({ account_id: ACC, type: 'mensaje', summary: 'x' }).expect(400);
    expect(account().last_contact_at).toBe(OLD);
  });

  describe('GET /api/activities', () => {
    beforeEach(() => {
      fake.table('activities').push(
        { id: 'a1', account_id: ACC, project_id: null, member_id: MEMBER_IDS.SM, type: 'nota', summary: '1', occurred_at: '2026-12-01T00:00:00Z' },
        { id: 'a2', account_id: ACC, project_id: null, member_id: MEMBER_IDS.JP, type: 'nota', summary: '2', occurred_at: '2026-12-05T00:00:00Z' },
        { id: 'a3', account_id: null, project_id: PRJ, member_id: null, type: 'nota', summary: '3', occurred_at: '2026-12-03T00:00:00Z' },
      );
    });

    it('por account_id, desc, con member embebido', async () => {
      const res = await get(`?account_id=${ACC}`).expect(200);
      expect(res.body.map((a: Row) => a.id)).toEqual(['a2', 'a1']);
      expect(res.body[0].member.code).toBe('JP');
      expect(fake.calls('activities', 'select')[0].limit).toBeUndefined();
    });

    it('por project_id', async () => {
      const res = await get(`?project_id=${PRJ}`).expect(200);
      expect(res.body.map((a: Row) => a.id)).toEqual(['a3']);
    });

    it('sin filtro: todas, desc, máx 100', async () => {
      const res = await get().expect(200);
      expect(res.body.map((a: Row) => a.id)).toEqual(['a2', 'a3', 'a1']);
      expect(fake.calls('activities', 'select')[0].limit).toBe(100);
    });

    it('account_id no UUID → 400', async () => {
      await get('?account_id=x').expect(400);
    });
  });
});
