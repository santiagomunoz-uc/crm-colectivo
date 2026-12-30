import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { buildApp } from './helpers/app-accounts';
import { AUTH_IDS, FakeSupabase, makeFake, MEMBER_IDS, TOKENS } from './helpers/fake-supabase-accounts';

describe('Guard global de autenticación (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;

  beforeEach(async () => {
    fake = makeFake();
    app = await buildApp(fake);
  });
  afterEach(() => app.close());

  const get = (path: string, token?: string) => {
    const r = request(app.getHttpServer()).get(path);
    return token === undefined ? r : r.set('Authorization', token);
  };

  it('GET /api/health es público', async () => {
    await get('/api/health').expect(200, { ok: true });
    expect(fake.getUserCalls).toEqual([]);
  });

  it('GET /api/registro es público (no exige token)', async () => {
    // sin ?t → 400 del controlador, no 401 del guard
    await get('/api/registro').expect(400);
    expect(fake.getUserCalls).toEqual([]);
  });

  it('sin Authorization → 401', async () => {
    const res = await get('/api/accounts').expect(401);
    expect(res.body.message).toMatch(/Falta el token/);
    expect(fake.getUserCalls).toEqual([]);
  });

  it.each(['Basic abc', 'Bearer', 'Bearer ', 'token-sm'])('cabecera mal formada %p → 401', async (h) => {
    await get('/api/accounts', h).expect(401);
  });

  it('token inválido → 401 (y no consulta members)', async () => {
    const res = await get('/api/accounts', 'Bearer no-existe').expect(401);
    expect(res.body.message).toMatch(/inválido o vencido/);
    expect(fake.getUserCalls).toEqual(['no-existe']);
    expect(fake.calls('members')).toHaveLength(0);
  });

  it('si getUser lanza (red caída) → 401, no 500', async () => {
    fake.getUserThrows = new Error('fetch failed');
    const res = await get('/api/accounts', `Bearer ${TOKENS.SM}`).expect(401);
    expect(res.body.message).toMatch(/No se pudo validar/);
  });

  it('acepta "bearer" en minúsculas y recorta espacios del token', async () => {
    await get('/api/accounts', `bearer   ${TOKENS.SM}  `).expect(200);
    expect(fake.getUserCalls).toEqual([TOKENS.SM]);
  });

  it('integrante vinculado por auth_user_id → 200', async () => {
    await get('/api/accounts', `Bearer ${TOKENS.SM}`).expect(200);
    const q = fake.calls('members', 'select')[0];
    expect(q.filters).toEqual([{ kind: 'eq', col: 'auth_user_id', value: AUTH_IDS.SM, arg: undefined }]);
    expect(fake.calls('members', 'update')).toHaveLength(0);
  });

  it('primer acceso por correo (sin distinguir mayúsculas) vincula auth_user_id', async () => {
    await get('/api/accounts', `Bearer ${TOKENS.JP_UNLINKED}`).expect(200);
    const jp = fake.table('members').find((m) => m.id === MEMBER_IDS.JP)!;
    expect(jp.auth_user_id).toBe(AUTH_IDS.JP);
    const upd = fake.calls('members', 'update');
    expect(upd).toHaveLength(1);
    expect(upd[0].payload).toEqual({ auth_user_id: AUTH_IDS.JP });
    // segundo acceso: ya entra por auth_user_id, sin volver a actualizar
    await get('/api/accounts', `Bearer ${TOKENS.JP_UNLINKED}`).expect(200);
    expect(fake.calls('members', 'update')).toHaveLength(1);
  });

  it('usuario válido que no es integrante → 403', async () => {
    const res = await get('/api/accounts', `Bearer ${TOKENS.STRANGER}`).expect(403);
    expect(res.body.message).toMatch(/no está registrado/);
  });

  it('correo de un integrante ya vinculado a OTRO usuario → 403 y no re-vincula', async () => {
    fake.authUsers.set('token-impostor', { id: 'auth-impostor', email: 'sm@colectivo.test' });
    await get('/api/accounts', 'Bearer token-impostor').expect(403);
    expect(fake.table('members').find((m) => m.id === MEMBER_IDS.SM)!.auth_user_id).toBe(AUTH_IDS.SM);
    expect(fake.calls('members', 'update')).toHaveLength(0);
  });

  it('usuario sin correo y sin vínculo → 403', async () => {
    fake.authUsers.set('token-sin-correo', { id: 'auth-x' });
    await get('/api/accounts', 'Bearer token-sin-correo').expect(403);
  });

  it('los comodines LIKE del correo del usuario no hacen coincidir a otro integrante', async () => {
    // El correo del usuario se usa como patrón ILIKE: `_` y `%` son comodines.
    // Un usuario "juan_p@…" no debe vincularse al integrante "juanxp@…".
    fake.table('members').push({
      id: '00000000-0000-4000-8000-0000000000b1',
      code: 'XX',
      full_name: 'Otro',
      email: 'juanxp@colectivo.test',
      auth_user_id: null,
    });
    fake.authUsers.set('token-wild', { id: 'auth-wild', email: 'juan_p@colectivo.test' });
    await get('/api/accounts', 'Bearer token-wild').expect(403);
    fake.authUsers.set('token-pct', { id: 'auth-pct', email: '%@colectivo.test' });
    await get('/api/accounts', 'Bearer token-pct').expect(403);
    expect(fake.table('members').find((m) => m.code === 'XX')!.auth_user_id).toBeNull();
    // y el correo literal sí entra
    fake.authUsers.set('token-literal', { id: 'auth-literal', email: 'JuanXP@colectivo.test' });
    await get('/api/accounts', 'Bearer token-literal').expect(200);
    expect(fake.table('members').find((m) => m.code === 'XX')!.auth_user_id).toBe('auth-literal');
  });

  it('rutas inexistentes con token → 404', async () => {
    await get('/api/no-existe', `Bearer ${TOKENS.SM}`).expect(404);
  });
});
