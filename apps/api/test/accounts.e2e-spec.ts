import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { buildApp } from './helpers/app-accounts';
import { AUTH_IDS, FakeSupabase, makeFake, MEMBER_IDS, Row, TOKENS } from './helpers/fake-supabase-accounts';

// 2026-12-22 10:00 en Bogotá (UTC−5)
const NOW = new Date('2026-12-22T15:00:00.000Z');
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

const ACC = {
  a: '11111111-1111-4111-8111-000000000001',
  b: '11111111-1111-4111-8111-000000000002',
  c: '11111111-1111-4111-8111-000000000003',
  d: '11111111-1111-4111-8111-000000000004',
};
const MISSING = '99999999-9999-4999-8999-999999999999';

function seedAccounts(): Row[] {
  return [
    { id: ACC.a, name: 'Taller Bravo S.A.S.', kind: 'empresa', status: 'frio', priority: 2, owner_id: MEMBER_IDS.SM, region: 'Bogotá', city: 'Bogotá', country: 'Colombia', sector: 'Metalmecánica', offer: null, service_line_id: 2, next_followup_at: iso(NOW.getTime() - DAY), last_contact_at: null },
    { id: ACC.b, name: 'Alfa Flotas', kind: 'empresa', status: 'contactado', priority: 1, owner_id: MEMBER_IDS.SO, region: 'Antioquia', city: 'Medellín', country: 'Colombia', sector: 'Transporte', offer: 'Mantenimiento', service_line_id: 3, next_followup_at: iso(NOW.getTime() + 3 * DAY), last_contact_at: null },
    { id: ACC.c, name: 'Proyecto Workana CAD', kind: 'proyecto_abierto', status: 'frio', priority: null, owner_id: null, region: null, city: null, country: 'México', sector: null, offer: 'Planos SolidWorks', service_line_id: null, next_followup_at: null, last_contact_at: null },
    { id: ACC.d, name: 'Beta Ingeniería', kind: 'empresa', status: 'diagnostico', priority: null, owner_id: MEMBER_IDS.SM, region: 'Bogotá', city: 'Chía', country: 'Colombia', sector: 'Alimentos', offer: null, service_line_id: 1, next_followup_at: '2026-12-23T04:59:59.999Z', last_contact_at: null },
  ];
}

describe('Cuentas (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  const auth = `Bearer ${TOKENS.SM}`;
  const http = () => request(app.getHttpServer());
  const get = (p: string) => http().get(p).set('Authorization', auth);
  const post = (p: string, body?: object) => http().post(p).set('Authorization', auth).send(body ?? {});
  const patch = (p: string, body: object) => http().patch(p).set('Authorization', auth).send(body);
  const del = (p: string) => http().delete(p).set('Authorization', auth);
  const account = (id: string) => fake.table('accounts').find((a) => a.id === id)!;

  beforeAll(() => {
    jest.useFakeTimers({
      now: NOW,
      doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'],
    });
  });
  afterAll(() => jest.useRealTimers());

  beforeEach(async () => {
    jest.setSystemTime(NOW);
    fake = makeFake({ accounts: seedAccounts() });
    app = await buildApp(fake);
  });
  afterEach(() => app.close());

  // ───────────── GET /api/accounts ─────────────
  describe('GET /api/accounts', () => {
    it('lista todo con owner embebido; orden priority asc nulls last, luego name', async () => {
      const res = await get('/api/accounts').expect(200);
      expect(res.body.map((a: Row) => a.name)).toEqual([
        'Alfa Flotas', // 1
        'Taller Bravo S.A.S.', // 2
        'Beta Ingeniería', // null
        'Proyecto Workana CAD', // null
      ]);
      expect(res.body[0].owner).toMatchObject({ id: MEMBER_IDS.SO, code: 'SO' });
      expect(res.body[3].owner).toBeNull();
      const q = fake.calls('accounts', 'select')[0];
      expect(q.select).toBe('*, owner:members!accounts_owner_id_fkey(*)');
      expect(q.orders).toEqual([
        { col: 'priority', ascending: true, nullsFirst: false },
        { col: 'name', ascending: true },
      ]);
    });

    it.each([
      ['status=contactado', [ACC.b]],
      [`owner_id=${MEMBER_IDS.SM}`, [ACC.a, ACC.d]],
      ['kind=proyecto_abierto', [ACC.c]],
      ['region=Bogot%C3%A1', [ACC.a, ACC.d]],
      ['region=%20%20', [ACC.b, ACC.a, ACC.d, ACC.c]], // vacío tras recortar → no filtra
      ['priority_only=true', [ACC.b, ACC.a]],
      ['priority_only=1', [ACC.b, ACC.a]],
      ['priority_only=false', [ACC.b, ACC.a, ACC.d, ACC.c]],
      [`status=frio&owner_id=${MEMBER_IDS.SM}`, [ACC.a]],
    ])('filtro %s', async (qs, ids) => {
      const res = await get(`/api/accounts?${qs}`).expect(200);
      expect(res.body.map((a: Row) => a.id)).toEqual(ids);
    });

    it('priority_only usa not(priority is null)', async () => {
      await get('/api/accounts?priority_only=true').expect(200);
      expect(fake.calls('accounts', 'select')[0].filters).toContainEqual({ kind: 'not', col: 'priority', value: null, arg: 'is' });
    });

    it('due=true: next_followup_at ≤ fin del día en Bogotá', async () => {
      const res = await get('/api/accounts?due=true').expect(200);
      expect(res.body.map((a: Row) => a.id)).toEqual([ACC.a, ACC.d]);
      expect(fake.calls('accounts', 'select')[0].filters).toContainEqual({
        kind: 'lte',
        col: 'next_followup_at',
        value: '2026-12-23T04:59:59.999Z',
        arg: undefined,
      });
    });

    it('due=true a las 22:00 de Bogotá sigue usando el día local (no el UTC)', async () => {
      jest.setSystemTime(new Date('2026-12-23T03:00:00.000Z')); // 22-dic 22:00 Bogotá
      await get('/api/accounts?due=true').expect(200);
      const f = fake.calls('accounts', 'select')[0].filters.find((x) => x.kind === 'lte')!;
      expect(f.value).toBe('2026-12-23T04:59:59.999Z');
    });

    it.each([
      ['bravo', [ACC.a]],
      ['MEDELLÍN', [ACC.b]],
      ['méxico', [ACC.c]],
      ['alimentos', [ACC.d]],
      ['solidworks', [ACC.c]],
      ['S.A.S.', [ACC.a]],
      ['bravo,(x)', []], // los caracteres reservados se vuelven espacios: "bravo  x" no coincide
      ['   ', [ACC.b, ACC.a, ACC.d, ACC.c]],
      ['%', [ACC.b, ACC.a, ACC.d, ACC.c]], // solo caracteres reservados → sin filtro
    ])('q=%p busca en name/city/country/sector/offer', async (q, ids) => {
      const res = await get(`/api/accounts?q=${encodeURIComponent(q)}`).expect(200);
      expect(res.body.map((a: Row) => a.id)).toEqual(ids);
    });

    it('q arma un or() con ilike entre comillas en las 5 columnas', async () => {
      await get('/api/accounts?q=Bravo').expect(200);
      const f = fake.calls('accounts', 'select')[0].filters.find((x) => x.kind === 'or')!;
      expect(f.value).toBe(
        'name.ilike."%Bravo%",city.ilike."%Bravo%",country.ilike."%Bravo%",sector.ilike."%Bravo%",offer.ilike."%Bravo%"',
      );
    });

    it.each(['status=caliente', 'kind=persona', 'owner_id=JP', 'owner_id=123', `q=${'x'.repeat(201)}`])(
      'query inválida %s → 400',
      async (qs) => {
        await get(`/api/accounts?${qs}`).expect(400);
      },
    );

    it('error de BD desconocido → 500 genérico', async () => {
      fake.fail({ table: 'accounts', op: 'select', error: { code: 'XX000', message: 'secreto interno' } });
      const res = await get('/api/accounts').expect(500);
      expect(JSON.stringify(res.body)).not.toContain('secreto interno');
    });
  });

  // ───────────── pipeline / detalle ─────────────
  it('GET /api/accounts/pipeline cuenta los 10 lead_status (también los vacíos)', async () => {
    const res = await get('/api/accounts/pipeline').expect(200);
    expect(res.body).toEqual([
      { status: 'frio', count: 2 },
      { status: 'contactado', count: 1 },
      { status: 'seguimiento_1', count: 0 },
      { status: 'seguimiento_2', count: 0 },
      { status: 'respondio', count: 0 },
      { status: 'diagnostico', count: 1 },
      { status: 'cotizacion', count: 0 },
      { status: 'ganado', count: 0 },
      { status: 'perdido', count: 0 },
      { status: 'descartado', count: 0 },
    ]);
  });

  describe('GET /api/accounts/:id', () => {
    it('devuelve cuenta + owner + contacts + activities (desc) + projects', async () => {
      fake.table('contacts').push(
        { id: 'c2', account_id: ACC.a, full_name: 'Luis', created_at: '2026-12-02' },
        { id: 'c1', account_id: ACC.a, full_name: 'Ana', created_at: '2026-12-01' },
        { id: 'cx', account_id: ACC.b, full_name: 'Otro', created_at: '2026-12-01' },
      );
      fake.table('activities').push(
        { id: 'act1', account_id: ACC.a, member_id: MEMBER_IDS.SM, type: 'nota', summary: 'vieja', occurred_at: '2026-12-01T00:00:00Z' },
        { id: 'act2', account_id: ACC.a, member_id: MEMBER_IDS.JP, type: 'nota', summary: 'nueva', occurred_at: '2026-12-10T00:00:00Z' },
      );
      fake.table('projects').push({ id: 'p1', account_id: ACC.a, name: 'Celda', lead_id: MEMBER_IDS.SM, created_at: '2026-12-05' });

      const res = await get(`/api/accounts/${ACC.a}`).expect(200);
      expect(res.body.id).toBe(ACC.a);
      expect(res.body.owner.code).toBe('SM');
      expect(res.body.contacts.map((c: Row) => c.full_name)).toEqual(['Ana', 'Luis']);
      expect(res.body.activities.map((a: Row) => a.id)).toEqual(['act2', 'act1']);
      expect(res.body.activities[0].member.code).toBe('JP');
      expect(res.body.projects).toHaveLength(1);
      expect(res.body.projects[0].lead.code).toBe('SM');
    });

    it('404 si no existe; 400 si el id no es UUID', async () => {
      const res = await get(`/api/accounts/${MISSING}`).expect(404);
      expect(res.body.message).toBe('Cuenta no encontrado');
      await get('/api/accounts/abc').expect(400);
    });
  });

  // ───────────── POST /api/accounts ─────────────
  describe('POST /api/accounts', () => {
    it('crea en frío por defecto, sin seguimiento', async () => {
      const res = await post('/api/accounts', { name: 'Nueva SAS', owner_id: MEMBER_IDS.JP }).expect(201);
      expect(res.body).toMatchObject({ name: 'Nueva SAS', status: 'frio', next_followup_at: null, owner_id: MEMBER_IDS.JP });
      expect(res.body.owner.code).toBe('JP');
      // added_by = integrante autenticado (SM) si no viene (CONTRACT.md · Prospección)
      expect(fake.calls('accounts', 'insert')[0].payload).toEqual({ name: 'Nueva SAS', owner_id: MEMBER_IDS.JP, added_by: MEMBER_IDS.SM });
    });

    it('con status inicial contactado aplica reglas (+3 días y last_contact_at)', async () => {
      const res = await post('/api/accounts', { name: 'X', status: 'contactado' }).expect(201);
      expect(res.body.next_followup_at).toBe(iso(NOW.getTime() + 3 * DAY));
      expect(res.body.last_contact_at).toBe(NOW.toISOString());
    });

    it('con status inicial y fechas explícitas respeta las fechas enviadas', async () => {
      const res = await post('/api/accounts', {
        name: 'X',
        status: 'diagnostico',
        next_followup_at: '2027-01-10T15:00:00.000Z',
      }).expect(201);
      expect(res.body.next_followup_at).toBe('2027-01-10T15:00:00.000Z');
      expect(res.body.last_contact_at).toBeNull();
    });

    it('whitelist: quita campos desconocidos (id, created_at, foo)', async () => {
      await post('/api/accounts', { name: 'X', foo: 1, id: MISSING, created_at: '2000-01-01' }).expect(201);
      expect(fake.calls('accounts', 'insert')[0].payload).toEqual({ name: 'X', added_by: MEMBER_IDS.SM });
    });

    it.each([
      [{}],
      [{ name: '' }],
      [{ name: 'X', kind: 'persona' }],
      [{ name: 'X', status: 'caliente' }],
      [{ name: 'X', owner_id: 'JP' }],
      [{ name: 'X', service_line_id: 7 }],
      [{ name: 'X', priority: 0 }],
      [{ name: 'X', priority: 1.5 }],
      [{ name: 'X', channel: 'fax' }],
      [{ name: 'X', budget_min_usd: -1 }],
      [{ name: 'X', next_followup_at: 'mañana' }],
    ])('body inválido %j → 400', async (body) => {
      await post('/api/accounts', body).expect(400);
      expect(fake.calls('accounts', 'insert')).toHaveLength(0);
    });

    it('acepta UUIDs de integrantes del seed (…-4000-8000-0000000000a2)', async () => {
      await post('/api/accounts', { name: 'X', owner_id: MEMBER_IDS.SM }).expect(201);
    });

    it('violación de FK (23503) → 400', async () => {
      fake.fail({ table: 'accounts', op: 'insert', error: { code: '23503', message: 'violates foreign key' } });
      await post('/api/accounts', { name: 'X', owner_id: MISSING }).expect(400);
    });
  });

  // ───────────── PATCH / DELETE ─────────────
  describe('PATCH /api/accounts/:id', () => {
    it('edita parcial e IGNORA status', async () => {
      const res = await patch(`/api/accounts/${ACC.a}`, { status: 'ganado', city: 'Cota', priority: 5 }).expect(200);
      expect(res.body).toMatchObject({ status: 'frio', city: 'Cota', priority: 5 });
      expect(res.body.owner.code).toBe('SM');
      expect(fake.calls('accounts', 'update')[0].payload).toEqual({ city: 'Cota', priority: 5 });
      expect(fake.calls('activities')).toHaveLength(0);
    });

    it('solo status (o vacío) → no actualiza y devuelve la cuenta', async () => {
      const res = await patch(`/api/accounts/${ACC.a}`, { status: 'ganado' }).expect(200);
      expect(res.body.status).toBe('frio');
      expect(fake.calls('accounts', 'update')).toHaveLength(0);
    });

    it('permite poner null (p. ej. quitar owner)', async () => {
      const res = await patch(`/api/accounts/${ACC.a}`, { owner_id: null }).expect(200);
      expect(res.body.owner_id).toBeNull();
      expect(res.body.owner).toBeNull();
    });

    it('404 si no existe (con y sin campos)', async () => {
      await patch(`/api/accounts/${MISSING}`, { city: 'X' }).expect(404);
      await patch(`/api/accounts/${MISSING}`, {}).expect(404);
    });

    it('valida tipos → 400', async () => {
      await patch(`/api/accounts/${ACC.a}`, { priority: 'alta' }).expect(400);
    });
  });

  it('DELETE /api/accounts/:id borra y luego 404', async () => {
    await del(`/api/accounts/${ACC.c}`).expect(200, { ok: true, id: ACC.c });
    expect(fake.table('accounts').some((a) => a.id === ACC.c)).toBe(false);
    await del(`/api/accounts/${ACC.c}`).expect(404);
  });

  // ───────────── POST /api/accounts/:id/status ─────────────
  describe('POST /api/accounts/:id/status', () => {
    const plus = (d: number) => iso(NOW.getTime() + d * DAY);
    it('member_id inexistente → 400 y la cuenta NO cambia (sin escritura a medias)', async () => {
      await post(`/api/accounts/${ACC.b}/status`, { status: 'respondio', member_id: MISSING }).expect(400);
      expect(account(ACC.b).status).toBe('contactado');
      expect(fake.calls('accounts', 'update')).toHaveLength(0);
      expect(fake.calls('activities', 'insert')).toHaveLength(0);
    });

    it.each([
      ['contactado', plus(3), true],
      ['seguimiento_1', plus(4), true],
      ['seguimiento_2', null, true],
      ['respondio', plus(2), false],
      ['diagnostico', plus(2), false],
      ['cotizacion', plus(2), false],
      ['ganado', null, false],
      ['perdido', null, false],
      ['descartado', null, false],
      ['frio', null, false],
    ])('→ %s: next_followup_at=%p, toca last_contact_at=%p', async (status, next, touches) => {
      account(ACC.b).last_contact_at = '2026-12-01T00:00:00.000Z';
      const res = await post(`/api/accounts/${ACC.b}/status`, { status }).expect(201);
      expect(res.body.status).toBe(status);
      expect(res.body.next_followup_at).toBe(next);
      expect(res.body.last_contact_at).toBe(touches ? NOW.toISOString() : '2026-12-01T00:00:00.000Z');
      expect(res.body.owner.code).toBe('SO');

      const acts = fake.table('activities');
      expect(acts).toHaveLength(1);
      expect(acts[0]).toMatchObject({
        account_id: ACC.b,
        project_id: null,
        type: 'cambio_estado',
        from_status: 'contactado',
        to_status: status,
        member_id: MEMBER_IDS.SM, // integrante del usuario actual
        occurred_at: NOW.toISOString(),
      });
    });

    it('resumen por defecto con etiquetas; nota si se envía', async () => {
      await post(`/api/accounts/${ACC.a}/status`, { status: 'contactado' }).expect(201);
      expect(fake.table('activities')[0].summary).toBe('Estado: En frío → Contactado');
      await post(`/api/accounts/${ACC.a}/status`, { status: 'seguimiento_1', note: '  Le escribí por WhatsApp ' }).expect(201);
      expect(fake.table('activities')[1].summary).toBe('Le escribí por WhatsApp');
      expect(fake.table('activities')[1].from_status).toBe('contactado');
      await post(`/api/accounts/${ACC.a}/status`, { status: 'seguimiento_2', note: '   ' }).expect(201);
      expect(fake.table('activities')[2].summary).toBe('Estado: Seguimiento 1 (día 3) → Seguimiento 2 (día 7)');
    });

    it('member_id explícito (UUID del seed) gana sobre el usuario actual', async () => {
      await post(`/api/accounts/${ACC.a}/status`, { status: 'contactado', member_id: MEMBER_IDS.MO }).expect(201);
      expect(fake.table('activities')[0].member_id).toBe(MEMBER_IDS.MO);
    });

    it('integrante vinculado en el primer acceso queda como autor', async () => {
      await http()
        .post(`/api/accounts/${ACC.a}/status`)
        .set('Authorization', `Bearer ${TOKENS.JP_UNLINKED}`)
        .send({ status: 'contactado' })
        .expect(201);
      expect(fake.table('activities')[0].member_id).toBe(MEMBER_IDS.JP);
      expect(fake.table('members').find((m) => m.id === MEMBER_IDS.JP)!.auth_user_id).toBe(AUTH_IDS.JP);
    });

    it('404 si la cuenta no existe (sin actualizar ni registrar)', async () => {
      await post(`/api/accounts/${MISSING}/status`, { status: 'contactado' }).expect(404);
      expect(fake.calls('accounts', 'update')).toHaveLength(0);
      expect(fake.table('activities')).toHaveLength(0);
    });

    it.each([[{}], [{ status: 'caliente' }], [{ status: 'contactado', member_id: 'SM' }], [{ status: 'contactado', note: 5 }]])(
      'body inválido %j → 400',
      async (body) => {
        await post(`/api/accounts/${ACC.a}/status`, body).expect(400);
      },
    );
  });

  // ───────────── POST /api/accounts/:id/convert ─────────────
  describe('POST /api/accounts/:id/convert', () => {
    it('crea proyecto anticipo_pendiente con defaults del owner y la línea; cuenta → ganado; actividad', async () => {
      const res = await post(`/api/accounts/${ACC.a}/convert`, { name: 'Celda robotizada', amount_cop: 12_000_000 }).expect(201);
      expect(res.body).toMatchObject({
        account_id: ACC.a,
        name: 'Celda robotizada',
        status: 'anticipo_pendiente',
        sold_by_id: MEMBER_IDS.SM,
        service_line_ids: [2],
        amount_cop: 12_000_000,
      });
      expect(fake.calls('projects', 'insert')[0].payload).toEqual({
        account_id: ACC.a,
        name: 'Celda robotizada',
        status: 'anticipo_pendiente',
        sold_by_id: MEMBER_IDS.SM,
        amount_cop: 12_000_000,
        service_line_ids: [2],
      });
      expect(account(ACC.a)).toMatchObject({ status: 'ganado', next_followup_at: null });
      const act = fake.table('activities')[0];
      expect(act).toMatchObject({
        account_id: ACC.a,
        project_id: res.body.id,
        type: 'cambio_estado',
        from_status: 'frio',
        to_status: 'ganado',
        member_id: MEMBER_IDS.SM,
        summary: 'Convertida en proyecto: Celda robotizada',
      });
    });

    it('respeta sold_by_id, lead_id, service_line_ids, package y billing explícitos', async () => {
      const res = await post(`/api/accounts/${ACC.a}/convert`, {
        name: 'P',
        sold_by_id: MEMBER_IDS.JP,
        lead_id: MEMBER_IDS.SO,
        service_line_ids: [3, 4, 2],
        package: 'flota_al_dia',
        billing: 'mensualidad',
        estimated_hours: 40,
      }).expect(201);
      expect(res.body).toMatchObject({
        sold_by_id: MEMBER_IDS.JP,
        lead_id: MEMBER_IDS.SO,
        service_line_ids: [3, 4, 2],
        package: 'flota_al_dia',
        billing: 'mensualidad',
        estimated_hours: 40,
      });
    });

    it('cuenta sin owner ni línea: no envía sold_by_id ni service_line_ids', async () => {
      await post(`/api/accounts/${ACC.c}/convert`, { name: 'P' }).expect(201);
      const payload = fake.calls('projects', 'insert')[0].payload;
      expect(payload).not.toHaveProperty('sold_by_id');
      expect(payload).not.toHaveProperty('service_line_ids');
    });

    it('si falla actualizar la cuenta, borra el proyecto creado (rollback) y responde error', async () => {
      fake.fail({ table: 'accounts', op: 'update', error: { code: 'XX000', message: 'boom' } });
      await post(`/api/accounts/${ACC.a}/convert`, { name: 'P' }).expect(500);
      expect(fake.table('projects')).toHaveLength(0);
      expect(fake.calls('projects', 'delete')).toHaveLength(1);
      expect(account(ACC.a).status).toBe('frio');
      expect(fake.table('activities')).toHaveLength(0);
    });

    it('si falla crear el proyecto, la cuenta no cambia', async () => {
      fake.fail({ table: 'projects', op: 'insert', error: { code: '23514', message: 'check violation' } });
      await post(`/api/accounts/${ACC.a}/convert`, { name: 'P' }).expect(400);
      expect(account(ACC.a).status).toBe('frio');
      expect(fake.calls('accounts', 'update')).toHaveLength(0);
    });

    it('convertir una cuenta ya ganada → 409 y no crea un segundo proyecto', async () => {
      account(ACC.a).status = 'ganado';
      const res = await post(`/api/accounts/${ACC.a}/convert`, { name: 'Otra vez' }).expect(409);
      expect(res.body.message).toMatch(/Nuevo proyecto/);
      expect(fake.calls('projects')).toHaveLength(0);
    });

    it('404 si la cuenta no existe', async () => {
      await post(`/api/accounts/${MISSING}/convert`, { name: 'P' }).expect(404);
      expect(fake.calls('projects')).toHaveLength(0);
    });

    it.each([
      [{}],
      [{ name: '' }],
      [{ name: 'P', package: 'premium' }],
      [{ name: 'P', billing: 'anual' }],
      [{ name: 'P', service_line_ids: [0] }],
      [{ name: 'P', service_line_ids: [7] }],
      [{ name: 'P', service_line_ids: 2 }],
      [{ name: 'P', amount_cop: -5 }],
      [{ name: 'P', sold_by_id: 'SM' }],
    ])('body inválido %j → 400', async (body) => {
      await post(`/api/accounts/${ACC.a}/convert`, body).expect(400);
      expect(fake.calls('projects')).toHaveLength(0);
    });
  });

  // ───────────── Contactos ─────────────
  describe('Contactos', () => {
    it('POST /api/accounts/:id/contacts crea con account_id de la ruta (ignora el del body)', async () => {
      const res = await post(`/api/accounts/${ACC.a}/contacts`, {
        full_name: 'Ana Pérez',
        position: 'Gerente',
        is_decision_maker: true,
        account_id: ACC.b,
      }).expect(201);
      expect(res.body).toMatchObject({ account_id: ACC.a, full_name: 'Ana Pérez', is_decision_maker: true });
      expect(fake.calls('contacts', 'insert')[0].payload).toEqual({
        full_name: 'Ana Pérez',
        position: 'Gerente',
        is_decision_maker: true,
        account_id: ACC.a,
      });
    });

    it('POST contacto: 404 cuenta inexistente; 400 sin nombre', async () => {
      await post(`/api/accounts/${MISSING}/contacts`, { full_name: 'X' }).expect(404);
      await post(`/api/accounts/${ACC.a}/contacts`, {}).expect(400);
      await post(`/api/accounts/${ACC.a}/contacts`, { full_name: 'X', is_decision_maker: 'si' }).expect(400);
      expect(fake.calls('contacts', 'insert')).toHaveLength(0);
    });

    it('PATCH /api/contacts/:id edita; vacío devuelve el contacto; 404 si no existe', async () => {
      const id = '22222222-2222-4222-8222-000000000001';
      fake.table('contacts').push({ id, account_id: ACC.a, full_name: 'Ana' });
      const res = await patch(`/api/contacts/${id}`, { phone: '300' }).expect(200);
      expect(res.body).toMatchObject({ id, phone: '300', full_name: 'Ana' });
      await patch(`/api/contacts/${id}`, {}).expect(200);
      await patch(`/api/contacts/${MISSING}`, { phone: '1' }).expect(404);
      await patch(`/api/contacts/${MISSING}`, {}).expect(404);
      await patch(`/api/contacts/${id}`, { full_name: '' }).expect(400);
    });

    it('DELETE /api/contacts/:id borra; luego 404', async () => {
      const id = '22222222-2222-4222-8222-000000000002';
      fake.table('contacts').push({ id, account_id: ACC.a, full_name: 'Ana' });
      await del(`/api/contacts/${id}`).expect(200, { ok: true, id });
      await del(`/api/contacts/${id}`).expect(404);
      await del('/api/contacts/no-uuid').expect(400);
    });
  });
});
