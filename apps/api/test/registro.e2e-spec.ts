import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createInviteToken } from '../src/common/invite';
import { buildApp, INVITE_SECRET_TEST } from './helpers/app-accounts';
import { AUTH_IDS, FakeSupabase, makeFake, MEMBER_IDS } from './helpers/fake-supabase-accounts';

describe('Registro con enlace firmado (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  const tok = (code: string, ttlDays = 14, now = Date.now()) => createInviteToken(code, INVITE_SECRET_TEST, ttlDays, now);
  const info = (t?: string) => {
    const r = request(app.getHttpServer()).get('/api/registro');
    return t === undefined ? r : r.query({ t });
  };
  const register = (body: object) => request(app.getHttpServer()).post('/api/registro').send(body);
  const jp = () => fake.table('members').find((m) => m.id === MEMBER_IDS.JP)!;
  const PASSWORD = 'clave-segura-123';

  beforeEach(async () => {
    fake = makeFake();
    app = await buildApp(fake);
  });
  afterEach(() => app.close());

  describe('GET /api/registro?t=', () => {
    it('token válido → datos públicos del integrante, used=false', async () => {
      const res = await info(tok('JP')).expect(200);
      expect(res.body).toEqual({
        code: 'JP',
        full_name: 'Juan Pablo Rondón',
        role: 'Proyectos y comercial',
        color: '#2A7F86',
        used: false,
      });
      expect(res.body).not.toHaveProperty('email');
    });

    it('integrante ya vinculado → used=true', async () => {
      const res = await info(tok('SM')).expect(200);
      expect(res.body.used).toBe(true);
    });

    it('sin t → 400', async () => {
      await info().expect(400);
    });

    it('token basura / firmado con otra clave / alterado → 404', async () => {
      await info('basura').expect(404);
      await info(createInviteToken('JP', 'otra-clave'.padEnd(40, 'z'))).expect(404);
      const [, sig] = tok('JP').split('.');
      const forged = Buffer.from(JSON.stringify({ c: 'SM', e: Date.now() + 1e9 })).toString('base64url');
      await info(`${forged}.${sig}`).expect(404);
    });

    it('token vencido → 410', async () => {
      const res = await info(tok('JP', 1, Date.now() - 2 * 86_400_000)).expect(410);
      expect(res.body.message).toMatch(/venció/);
    });

    it('código válido pero sin integrante → 404', async () => {
      await info(tok('ZZ')).expect(404);
    });
  });

  describe('POST /api/registro', () => {
    it('crea el usuario con la API de admin y vincula al integrante (correo normalizado)', async () => {
      const res = await register({ token: tok('JP'), email: 'Juan.Nuevo@Mail.TEST', password: PASSWORD }).expect(201);
      expect(res.body).toEqual({ ok: true, code: 'JP', full_name: 'Juan Pablo Rondón', email: 'juan.nuevo@mail.test' });
      expect(fake.createUserCalls).toEqual([
        {
          email: 'juan.nuevo@mail.test',
          password: PASSWORD,
          email_confirm: true,
          user_metadata: { full_name: 'Juan Pablo Rondón', member_code: 'JP' },
        },
      ]);
      expect(jp().email).toBe('juan.nuevo@mail.test');
      expect(jp().auth_user_id).toMatch(/^auth-/);
      const link = fake.calls('members', 'update')[0];
      expect(link.filters).toEqual([
        { kind: 'eq', col: 'id', value: MEMBER_IDS.JP, arg: undefined },
        { kind: 'is', col: 'auth_user_id', value: null, arg: undefined },
      ]);
      expect(fake.deleteUserCalls).toEqual([]);
    });

    it('puede registrarse con el mismo correo que ya tenía su integrante', async () => {
      await register({ token: tok('JP'), email: 'jp@colectivo.test', password: PASSWORD }).expect(201);
    });

    it('enlace ya usado (auth_user_id no nulo) → 409 sin crear usuario', async () => {
      const res = await register({ token: tok('SM'), email: 'x@mail.test', password: PASSWORD }).expect(409);
      expect(res.body.message).toMatch(/ya se usó/);
      expect(fake.createUserCalls).toHaveLength(0);
    });

    it('correo de otro integrante → 409 sin crear usuario', async () => {
      const res = await register({ token: tok('JP'), email: 'SM@colectivo.test', password: PASSWORD }).expect(409);
      expect(res.body.message).toMatch(/otro integrante/);
      expect(fake.createUserCalls).toHaveLength(0);
    });

    it('un `_` en el correo no choca con otro integrante por comodín', async () => {
      fake.table('members').find((m) => m.id === MEMBER_IDS.SO)!.email = 'juanxp@mail.test';
      await register({ token: tok('JP'), email: 'juan_p@mail.test', password: PASSWORD }).expect(201);
    });

    it('Auth dice que el correo ya existe → 409', async () => {
      fake.createUserResult = () => ({ data: { user: null }, error: { message: 'A user with this email address has already been registered' } });
      await register({ token: tok('JP'), email: 'x@mail.test', password: PASSWORD }).expect(409);
      expect(jp().auth_user_id).toBeNull();
    });

    it('otro error de Auth → 400 con su mensaje', async () => {
      fake.createUserResult = () => ({ data: { user: null }, error: { message: 'Password is too weak' } });
      const res = await register({ token: tok('JP'), email: 'x@mail.test', password: PASSWORD }).expect(400);
      expect(res.body.message).toBe('Password is too weak');
    });

    it('carrera: alguien vinculó el integrante mientras se creaba el usuario → borra el usuario creado y 409', async () => {
      fake.createUserResult = () => {
        jp().auth_user_id = 'auth-ganador';
        return { data: { user: { id: 'auth-perdedor' } }, error: null };
      };
      await register({ token: tok('JP'), email: 'x@mail.test', password: PASSWORD }).expect(409);
      expect(fake.deleteUserCalls).toEqual(['auth-perdedor']);
      expect(jp().auth_user_id).toBe('auth-ganador');
    });

    it('error de BD al vincular → borra el usuario creado', async () => {
      fake.createUserResult = () => ({ data: { user: { id: 'auth-nuevo' } }, error: null });
      fake.fail({ table: 'members', op: 'update', error: { code: 'XX000', message: 'down' } });
      await register({ token: tok('JP'), email: 'x@mail.test', password: PASSWORD }).expect(409);
      expect(fake.deleteUserCalls).toEqual(['auth-nuevo']);
    });

    it('token vencido → 410; inválido → 404 (sin crear usuario)', async () => {
      await register({ token: tok('JP', 1, Date.now() - 2 * 86_400_000), email: 'x@mail.test', password: PASSWORD }).expect(410);
      await register({ token: 'x.y', email: 'x@mail.test', password: PASSWORD }).expect(404);
      expect(fake.createUserCalls).toHaveLength(0);
    });

    it.each([
      [{ email: 'x@mail.test', password: PASSWORD }],
      [{ token: 'T', email: 'no-es-correo', password: PASSWORD }],
      [{ token: 'T', password: PASSWORD }],
      [{ token: 'T', email: 'x@mail.test', password: '123456789' }], // 9 < 10
      [{ token: 'T', email: 'x@mail.test', password: 'x'.repeat(73) }],
      [{ token: 'T', email: 'x@mail.test' }],
      [{ token: 'x'.repeat(501), email: 'x@mail.test', password: PASSWORD }],
    ])('body inválido %j → 400', async (body) => {
      const b = { ...body } as Record<string, string>;
      if (b.token === 'T') b.token = tok('JP');
      await register(b).expect(400);
      expect(fake.createUserCalls).toHaveLength(0);
    });

    it('contraseña de exactamente 10 caracteres es válida', async () => {
      await register({ token: tok('JP'), email: 'x@mail.test', password: '1234567890' }).expect(201);
    });

    it('mensajes de validación en español', async () => {
      const res = await register({ token: tok('JP'), email: 'malo', password: 'corta' }).expect(400);
      expect(res.body.message).toEqual(
        expect.arrayContaining(['Correo inválido', 'La contraseña debe tener al menos 10 caracteres']),
      );
    });

    it('no requiere Authorization y no llama a getUser', async () => {
      await register({ token: tok('JP'), email: 'x@mail.test', password: PASSWORD }).expect(201);
      expect(fake.getUserCalls).toEqual([]);
      expect(AUTH_IDS.SM).toBeDefined();
    });
  });
});
