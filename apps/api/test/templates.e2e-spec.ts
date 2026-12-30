import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { buildApp } from './helpers/app-accounts';
import { FakeSupabase, makeFake, TOKENS } from './helpers/fake-supabase-accounts';

const T1 = '33333333-3333-4333-8333-000000000001';
const MISSING = '99999999-9999-4999-8999-999999999999';

describe('Plantillas (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  const auth = `Bearer ${TOKENS.SM}`;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    fake = makeFake({
      message_templates: [{ id: T1, name: 'Taller · inglés', language: 'en', audience: 'taller', body: 'Hi [name]' }],
    });
    app = await buildApp(fake);
  });
  afterEach(async () => app?.close());

  it.each([
    ['get', '/api/templates'],
    ['post', '/api/templates'],
    ['patch', `/api/templates/${T1}`],
    ['delete', `/api/templates/${T1}`],
  ])('%s %s sin token → 401', async (method, path) => {
    await (http() as any)[method](path).send({}).expect(401);
    expect(fake.calls('message_templates')).toHaveLength(0);
  });

  it('POST crea la plantilla (recorta espacios)', async () => {
    const res = await http()
      .post('/api/templates')
      .set('Authorization', auth)
      .send({ name: '  Software · español ', language: 'es', audience: 'software', body: 'Hola, [nombre].' })
      .expect(201);
    expect(res.body).toMatchObject({ name: 'Software · español', language: 'es', audience: 'software', body: 'Hola, [nombre].' });
    expect(res.body.id).toEqual(expect.any(String));
    expect(fake.table('message_templates')).toHaveLength(2);
  });

  it.each([
    [{ language: 'es', audience: 'general', body: 'x' }],
    [{ name: '', language: 'es', audience: 'general', body: 'x' }],
    [{ name: 'a'.repeat(121), language: 'es', audience: 'general', body: 'x' }],
    [{ name: 'n', language: 'fr', audience: 'general', body: 'x' }],
    [{ name: 'n', language: 'es', audience: 'otro', body: 'x' }],
    [{ name: 'n', language: 'es', audience: 'general', body: '   ' }],
    [{ name: 'n', language: 'es', audience: 'general', body: 'b'.repeat(4001) }],
  ])('POST inválido #%# → 400', async (body) => {
    await http().post('/api/templates').set('Authorization', auth).send(body).expect(400);
    expect(fake.calls('message_templates', 'insert')).toHaveLength(0);
  });

  it('PATCH parcial', async () => {
    const res = await http().patch(`/api/templates/${T1}`).set('Authorization', auth).send({ body: 'Hi [name], new' }).expect(200);
    expect(res.body).toMatchObject({ id: T1, name: 'Taller · inglés', body: 'Hi [name], new' });
    expect(fake.calls('message_templates', 'update')[0].payload).toEqual({ body: 'Hi [name], new' });
  });

  it('PATCH valida enums y 404 si no existe', async () => {
    await http().patch(`/api/templates/${T1}`).set('Authorization', auth).send({ language: 'fr' }).expect(400);
    await http().patch(`/api/templates/${MISSING}`).set('Authorization', auth).send({ name: 'x' }).expect(404);
    await http().patch('/api/templates/no-uuid').set('Authorization', auth).send({ name: 'x' }).expect(400);
  });

  it('PATCH vacío devuelve la plantilla; 404 si no existe', async () => {
    const res = await http().patch(`/api/templates/${T1}`).set('Authorization', auth).send({}).expect(200);
    expect(res.body.id).toBe(T1);
    await http().patch(`/api/templates/${MISSING}`).set('Authorization', auth).send({}).expect(404);
  });

  it('DELETE → { ok: true }; 404 si no existe', async () => {
    const res = await http().delete(`/api/templates/${T1}`).set('Authorization', auth).expect(200);
    expect(res.body).toEqual({ ok: true });
    expect(fake.table('message_templates')).toHaveLength(0);
    const gone = await http().delete(`/api/templates/${T1}`).set('Authorization', auth).expect(404);
    expect(gone.body.message).toBe('Plantilla no encontrada');
  });
});
