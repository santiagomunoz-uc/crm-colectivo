import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { buildApp } from './helpers/app-accounts';
import { FakeSupabase, makeFake, MEMBER_IDS, Row, TOKENS } from './helpers/fake-supabase-accounts';

// Lunes 28-dic-2026 10:00 en Bogotá (UTC−5). Semana Bogotá: [2026-12-28T05:00Z, 2027-01-04T05:00Z).
const NOW = new Date('2026-12-28T15:00:00.000Z');
const WEEK_START = '2026-12-28T05:00:00.000Z';
const JUST_BEFORE_WEEK = '2026-12-28T04:59:59.999Z'; // domingo 23:59:59.999 en Bogotá
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const ID = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`;
const MISSING = '99999999-9999-4999-8999-999999999999';

describe('Prospección (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  const auth = `Bearer ${TOKENS.SM}`;
  const http = () => request(app.getHttpServer());
  const get = (p: string) => http().get(p).set('Authorization', auth);
  const post = (p: string, body?: unknown) => http().post(p).set('Authorization', auth).send(body as object);
  const patch = (p: string, body: object) => http().patch(p).set('Authorization', auth).send(body);
  const del = (p: string) => http().delete(p).set('Authorization', auth);
  const accounts = () => fake.table('accounts');

  async function start(seed: Record<string, Row[]> = {}) {
    fake = makeFake(seed);
    app = await buildApp(fake);
  }

  beforeAll(() => {
    jest.useFakeTimers({
      now: NOW,
      doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'],
    });
  });
  afterAll(() => jest.useRealTimers());
  beforeEach(() => jest.setSystemTime(NOW));
  afterEach(async () => app?.close());

  // ───────────── auth ─────────────
  describe('auth', () => {
    beforeEach(() => start());
    it.each([
      ['post', '/api/prospecting/check'],
      ['post', '/api/prospecting/import'],
      ['get', '/api/prospecting/batches'],
      ['delete', `/api/prospecting/batches/${MISSING}`],
      ['get', '/api/prospecting/summary'],
      ['post', `/api/accounts/${MISSING}/verify`],
    ])('%s %s sin token → 401', async (method, path) => {
      await (http() as any)[method](path).send({}).expect(401);
      expect(fake.calls('accounts')).toHaveLength(0);
    });

    it('usuario que no es integrante → 403', async () => {
      await http().get('/api/prospecting/summary').set('Authorization', `Bearer ${TOKENS.STRANGER}`).expect(403);
    });
  });

  // ───────────── POST /check ─────────────
  describe('POST /api/prospecting/check', () => {
    beforeEach(() =>
      start({
        accounts: [
          { id: ID(1), name: 'Ingeniería S.A.S.', status: 'contactado', owner_id: MEMBER_IDS.SO, website: 'https://www.ingenieria.co' },
          { id: ID(2), name: 'Proyecto CAD', status: 'frio', owner_id: null, platform_url: 'https://www.workana.com/job/cad-1' },
          { id: ID(3), name: 'Juan', status: 'frio', email: 'juan@gmail.com' },
        ],
      }),
    );

    it('por nombre normalizado, con owner_code', async () => {
      const res = await post('/api/prospecting/check', { name: 'ingenieria sas' }).expect(200);
      expect(res.body).toEqual({
        duplicates: [{ id: ID(1), name: 'Ingeniería S.A.S.', status: 'contactado', owner_code: 'SO', reason: 'nombre' }],
      });
    });

    it('por dominio (correo corporativo) y por enlace', async () => {
      const a = await post('/api/prospecting/check', { name: 'Otra', email: 'ventas@ingenieria.co' }).expect(200);
      expect(a.body.duplicates).toEqual([expect.objectContaining({ id: ID(1), reason: 'dominio' })]);
      const b = await post('/api/prospecting/check', { name: 'Nuevo', platform_url: 'https://www.workana.com/job/cad-1/?r=1' }).expect(200);
      expect(b.body.duplicates).toEqual([{ id: ID(2), name: 'Proyecto CAD', status: 'frio', owner_code: null, reason: 'enlace' }]);
    });

    it('gmail no cuenta como dominio; sin coincidencias → []', async () => {
      const res = await post('/api/prospecting/check', { name: 'Pedro', email: 'pedro@gmail.com' }).expect(200);
      expect(res.body).toEqual({ duplicates: [] });
    });

    it.each([[{}], [{ name: 5 }], [{ name: 'X', website: 3 }]])('body inválido %j → 400', async (body) => {
      await post('/api/prospecting/check', body).expect(400);
    });

    it('pagina más allá de 1000 filas y devuelve máx 5', async () => {
      await app.close();
      const many: Row[] = Array.from({ length: 1003 }, (_, i) => ({ id: ID(1000 + i), name: `Empresa ${i}`, status: 'frio' }));
      for (let i = 0; i < 7; i++) many.push({ id: `ffffffff-ffff-4fff-8fff-00000000000${i}`, name: 'Acme Ltda', status: 'frio' });
      await start({ accounts: many });
      const res = await post('/api/prospecting/check', { name: 'ACME' }).expect(200);
      expect(res.body.duplicates).toHaveLength(5);
      expect(res.body.duplicates.every((d: Row) => d.id.startsWith('ffffffff'))).toBe(true);
      expect(fake.calls('accounts', 'select')).toHaveLength(2); // dos páginas
    });
  });

  // ───────────── POST /import ─────────────
  describe('POST /api/prospecting/import', () => {
    beforeEach(() =>
      start({
        accounts: [{ id: ID(1), name: 'Taller Bravo S.A.S.', status: 'contactado', website: 'tallerbravo.com' }],
      }),
    );

    const rows = [
      { name: 'Alfa Ingeniería', website: 'https://alfa.co', status: 'cotizacion', owner_id: MEMBER_IDS.JP, foo: 'x' }, // 0 nuevo
      { name: 'taller bravo' }, // 1 duplicado (BD, nombre)
      { name: '' }, // 2 inválido
      { name: 'Beta', email: 'ventas@alfa.co' }, // 3 duplicado de la fila 0 (dominio)
      { name: 'Gamma', priority: 0, kind: 'persona' }, // 4 inválido
      { name: '  Delta  ', source: 'Red directa', city: '   ', added_by: MEMBER_IDS.MO }, // 5 nuevo
      'no soy un objeto', // 6 inválido
      { name: 'Alfa Ingenieria SAS' }, // 7 duplicado de la fila 0 (nombre)
    ];

    it('dry_run: clasifica cada fila y no crea nada', async () => {
      const res = await post('/api/prospecting/import', { source: 'SECOP II', file_name: 'secop.csv', dry_run: true, rows }).expect(200);
      expect(res.body.batch_id).toBeNull();
      expect(res.body.created).toBe(2);
      expect(res.body.skipped).toBe(6);
      expect(res.body.rows.map((r: Row) => r.result)).toEqual([
        'nuevo', 'duplicado', 'invalido', 'duplicado', 'invalido', 'nuevo', 'invalido', 'duplicado',
      ]);
      expect(res.body.rows[1]).toEqual({
        index: 1, result: 'duplicado', errors: [], duplicate: { id: ID(1), name: 'Taller Bravo S.A.S.', reason: 'nombre' },
      });
      expect(res.body.rows[3].duplicate).toEqual({ id: null, name: 'Alfa Ingeniería', reason: 'dominio', index: 0 });
      expect(res.body.rows[7].duplicate).toEqual({ id: null, name: 'Alfa Ingeniería', reason: 'nombre', index: 0 });
      expect(res.body.rows[2].errors).toEqual(['name: es obligatorio']);
      expect(res.body.rows[4].errors).toEqual(
        expect.arrayContaining([
          'priority: debe ser mayor o igual a 1',
          'kind: valor no permitido (opciones: empresa, proyecto_abierto)',
        ]),
      );
      expect(res.body.rows[6].errors).toEqual(['La fila no es un objeto con campos']);
      expect(fake.calls('accounts', 'insert')).toHaveLength(0);
      expect(fake.calls('import_batches')).toHaveLength(0);
      expect(accounts()).toHaveLength(1);
    });

    it('commit: crea el lote y solo las nuevas, en un único insert, en frío y con la trazabilidad', async () => {
      const res = await post('/api/prospecting/import', { source: 'SECOP II', file_name: 'secop.csv', dry_run: false, rows }).expect(200);
      const batch = fake.table('import_batches')[0];
      expect(res.body.batch_id).toBe(batch.id);
      expect(batch).toMatchObject({ source: 'SECOP II', file_name: 'secop.csv', created_by: MEMBER_IDS.SM, row_count: 2 });
      expect(res.body.created).toBe(2);
      expect(res.body.skipped).toBe(6);

      const inserts = fake.calls('accounts', 'insert');
      expect(inserts).toHaveLength(1);
      expect(inserts[0].payload).toEqual([
        {
          name: 'Alfa Ingeniería', website: 'https://alfa.co', owner_id: MEMBER_IDS.JP,
          status: 'frio', source: 'SECOP II', added_by: MEMBER_IDS.SM, import_batch_id: batch.id,
        },
        { name: 'Delta', source: 'Red directa', status: 'frio', added_by: MEMBER_IDS.SM, import_batch_id: batch.id },
      ]);
      // El lote se crea antes que las cuentas.
      // (después va la notificación a JP, a quien se le asignó Alfa: ver notifications.e2e-spec.ts)
      const order = fake.log.filter((l) => l.op === 'insert').map((l) => l.table);
      expect(order).toEqual(['import_batches', 'accounts', 'notifications']);
      // Los duplicados dentro del archivo apuntan a la cuenta creada.
      const alfa = accounts().find((a) => a.name === 'Alfa Ingeniería')!;
      expect(res.body.rows[3].duplicate.id).toBe(alfa.id);
      expect(res.body.rows[7].duplicate.id).toBe(alfa.id);
      expect(accounts()).toHaveLength(3);
    });

    it('sin filas nuevas no crea lote', async () => {
      const res = await post('/api/prospecting/import', {
        source: 'TED', dry_run: false, rows: [{ name: 'Taller Bravo' }, { name: 'X', website: 'www.tallerbravo.com/a' }, {}],
      }).expect(200);
      expect(res.body).toMatchObject({ batch_id: null, created: 0, skipped: 3 });
      expect(fake.calls('import_batches')).toHaveLength(0);
      expect(fake.calls('accounts', 'insert')).toHaveLength(0);
    });

    it('si el insert de cuentas falla, borra el lote recién creado', async () => {
      fake.fail({ table: 'accounts', op: 'insert', error: { code: '23503', message: 'fk' } });
      await post('/api/prospecting/import', { source: 'TED', dry_run: false, rows: [{ name: 'Nueva' }] }).expect(400);
      expect(fake.table('import_batches')).toHaveLength(0);
    });

    it.each([
      [{ dry_run: true, rows: [] }],
      [{ source: '   ', dry_run: true, rows: [] }],
      [{ source: 'TED', rows: [] }],
      [{ source: 'TED', dry_run: 'si', rows: [] }],
      [{ source: 'TED', dry_run: true }],
      [{ source: 'TED', dry_run: true, rows: 'a,b' }],
    ])('body inválido %j → 400', async (body) => {
      await post('/api/prospecting/import', body).expect(400);
      expect(fake.calls('accounts', 'insert')).toHaveLength(0);
    });

    it('más de 500 filas → 400; 500 filas (cuerpo > 100 kb) se aceptan', async () => {
      const big = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Empresa ${i}`, notes: 'x'.repeat(300) }));
      const res = await post('/api/prospecting/import', { source: 'TED', dry_run: true, rows: big(501) }).expect(400);
      expect(JSON.stringify(res.body)).toContain('Máximo 500 filas');
      const ok = await post('/api/prospecting/import', { source: 'TED', dry_run: true, rows: big(500) }).expect(200);
      expect(ok.body.created).toBe(500);
    });
  });

  // ───────────── lotes ─────────────
  describe('lotes', () => {
    const B1 = ID(901);
    const B2 = ID(902);
    beforeEach(() =>
      start({
        import_batches: [
          { id: B1, source: 'SECOP II', file_name: 'a.csv', created_by: MEMBER_IDS.SM, row_count: 4, created_at: '2026-12-20T10:00:00Z' },
          { id: B2, source: 'Workana', file_name: null, created_by: null, row_count: 1, created_at: '2026-12-27T10:00:00Z' },
        ],
        accounts: [
          { id: ID(1), name: 'Uno', status: 'frio', import_batch_id: B1 },
          { id: ID(2), name: 'Dos', status: 'contactado', import_batch_id: B1 },
          { id: ID(3), name: 'Tres', status: 'frio', import_batch_id: B1 },
          { id: ID(4), name: 'Cuatro', status: 'frio', import_batch_id: B1 },
          { id: ID(5), name: 'Cinco', status: 'frio', import_batch_id: B2 },
          { id: ID(6), name: 'Suelta', status: 'frio', import_batch_id: null },
        ],
        activities: [{ id: 'act1', account_id: ID(3), type: 'nota', summary: 'llamé', occurred_at: '2026-12-21T00:00:00Z' }],
      }),
    );

    it('GET /batches: más recientes primero, con created_by y remaining', async () => {
      const res = await get('/api/prospecting/batches').expect(200);
      expect(res.body).toEqual([
        { id: B2, source: 'Workana', file_name: null, row_count: 1, created_at: '2026-12-27T10:00:00Z', created_by: null, remaining: 1 },
        {
          id: B1, source: 'SECOP II', file_name: 'a.csv', row_count: 4, created_at: '2026-12-20T10:00:00Z',
          created_by: { code: 'SM', full_name: 'Santiago Muñoz' }, remaining: 4,
        },
      ]);
      expect(fake.calls('import_batches', 'select')[0].limit).toBe(20);
    });

    it('DELETE /batches/:id: borra solo las que siguen en frío sin actividades; conserva el lote si quedan', async () => {
      const res = await del(`/api/prospecting/batches/${B1}`).expect(200);
      expect(res.body).toEqual({ deleted: 2, kept: 2 });
      expect(accounts().map((a) => a.id).sort()).toEqual([ID(2), ID(3), ID(5), ID(6)]);
      expect(fake.table('import_batches').map((b) => b.id)).toContain(B1);
      const list = await get('/api/prospecting/batches').expect(200);
      expect(list.body.find((b: Row) => b.id === B1).remaining).toBe(2);
    });

    it('DELETE /batches/:id: si no queda ninguna, borra el lote', async () => {
      const res = await del(`/api/prospecting/batches/${B2}`).expect(200);
      expect(res.body).toEqual({ deleted: 1, kept: 0 });
      expect(fake.table('import_batches').map((b) => b.id)).toEqual([B1]);
    });

    it('DELETE /batches/:id: 404 lote desconocido, 400 id no UUID', async () => {
      const res = await del(`/api/prospecting/batches/${MISSING}`).expect(404);
      expect(res.body.message).toBe('Lote no encontrado');
      await del('/api/prospecting/batches/abc').expect(400);
      expect(accounts()).toHaveLength(6);
    });
  });

  // ───────────── cuentas: verify / campos nuevos / calificación ─────────────
  describe('cuentas', () => {
    const ready = {
      id: ID(1), name: 'Lista', kind: 'empresa', status: 'frio', owner_id: MEMBER_IDS.SM, channel: 'correo',
      email: 'v@lista.co', offer: 'Automatizar', service_line_id: 2, recent_award: null,
    };
    beforeEach(() =>
      start({
        accounts: [
          ready,
          { ...ready, id: ID(2), name: 'Con conflicto', conflict: true },
          { id: ID(3), name: 'Proyecto', kind: 'proyecto_abierto', status: 'frio' },
        ],
        contacts: [
          { id: 'c1', account_id: ID(1), full_name: 'Gerente', is_decision_maker: true, created_at: '2026-12-01' },
          { id: 'c2', account_id: ID(2), full_name: 'Asistente', is_decision_maker: false, created_at: '2026-12-01' },
        ],
      }),
    );

    it('GET /accounts incluye qualification en cada fila (decisor con una sola consulta de contactos)', async () => {
      const res = await get('/api/accounts').expect(200);
      const by = (id: string) => res.body.find((a: Row) => a.id === id).qualification;
      expect(by(ID(1))).toMatchObject({ score: 5, ready: true });
      expect(by(ID(1)).checks.find((c: Row) => c.key === 'decisor').ok).toBe(true);
      expect(by(ID(2))).toMatchObject({ score: 4, ready: false });
      expect(by(ID(3))).toMatchObject({ score: 1, ready: false });
      expect(fake.calls('contacts', 'select')).toHaveLength(1);
    });

    it('GET /accounts/:id incluye qualification con sus contactos', async () => {
      const res = await get(`/api/accounts/${ID(1)}`).expect(200);
      expect(res.body.qualification.score).toBe(5);
      expect(res.body.qualification.checks).toHaveLength(6);
      expect(res.body.contacts).toHaveLength(1);
    });

    it('POST /accounts acepta source_url / conflict / conflict_note; added_by explícito se respeta', async () => {
      await post('/api/accounts', {
        name: 'Nueva', source_url: 'https://secop.gov.co/x', conflict: true, conflict_note: 'cliente del empleador', added_by: MEMBER_IDS.JP,
      }).expect(201);
      expect(fake.calls('accounts', 'insert')[0].payload).toEqual({
        name: 'Nueva', source_url: 'https://secop.gov.co/x', conflict: true, conflict_note: 'cliente del empleador', added_by: MEMBER_IDS.JP,
      });
      await post('/api/accounts', { name: 'X', conflict: 'si' }).expect(400);
      await post('/api/accounts', { name: 'X', added_by: 'SM' }).expect(400);
    });

    it('PATCH /accounts/:id acepta verified_at y conflict', async () => {
      await patch(`/api/accounts/${ID(3)}`, { verified_at: '2026-12-27T10:00:00Z', conflict: false, conflict_note: null }).expect(200);
      expect(fake.calls('accounts', 'update')[0].payload).toEqual({ verified_at: '2026-12-27T10:00:00Z', conflict: false, conflict_note: null });
      await patch(`/api/accounts/${ID(3)}`, { verified_at: 'ayer' }).expect(400);
    });

    it('POST /accounts/:id/verify: verified_at = now + actividad nota; devuelve la cuenta', async () => {
      const res = await post(`/api/accounts/${ID(3)}/verify`).expect(201);
      expect(res.body).toMatchObject({ id: ID(3), verified_at: NOW.toISOString() });
      expect(res.body).toHaveProperty('owner');
      expect(fake.table('activities')).toEqual([
        expect.objectContaining({
          account_id: ID(3), member_id: MEMBER_IDS.SM, type: 'nota', summary: 'Proyecto verificado: sigue abierto', occurred_at: NOW.toISOString(),
        }),
      ]);
    });

    it('POST /accounts/:id/verify: 404 si no existe, 400 si no es UUID', async () => {
      await post(`/api/accounts/${MISSING}/verify`).expect(404);
      await post('/api/accounts/abc/verify').expect(400);
      expect(fake.table('activities')).toHaveLength(0);
    });
  });

  // ───────────── GET /summary ─────────────
  describe('GET /api/prospecting/summary', () => {
    const base = { kind: 'empresa', status: 'frio', recent_award: null, service_line_id: null, channel: null, owner_id: null, offer: null };
    function dataset(): Record<string, Row[]> {
      return {
        accounts: [
          // A1: SM, lista, cumple los 6; creada esta semana (lunes 00:00 Bogotá exacto)
          { ...base, id: ID(1), name: 'A1', recent_award: 'Contrato', service_line_id: 2, channel: 'correo', email: 'a@a1.co', owner_id: MEMBER_IDS.SM, offer: 'X', added_by: MEMBER_IDS.SM, created_at: WEEK_START },
          // A2: SM, no lista; creada un instante antes del lunes (semana anterior)
          { ...base, id: ID(2), name: 'A2', owner_id: MEMBER_IDS.SM, added_by: MEMBER_IDS.SM, created_at: JUST_BEFORE_WEEK },
          // A3: JP, lo tendría todo pero hay conflicto
          { ...base, id: ID(3), name: 'A3', channel: 'telefono', phone: '300', owner_id: MEMBER_IDS.JP, offer: 'X', conflict: true, added_by: MEMBER_IDS.JP, created_at: ago(0.1) },
          // A4: sin responsable, proyecto abierto nunca verificado
          { ...base, id: ID(4), name: 'A4', kind: 'proyecto_abierto', service_line_id: 1, offer: 'Y', created_at: ago(10) },
          // A5: MO, proyecto abierto verificado hace 2 días (no vencido)
          { ...base, id: ID(5), name: 'A5', kind: 'proyecto_abierto', owner_id: MEMBER_IDS.MO, verified_at: ago(2), created_at: ago(10) },
          // A6: SO, proyecto abierto listo, verificado hace 4 días (vencido)
          { ...base, id: ID(6), name: 'A6', kind: 'proyecto_abierto', service_line_id: 3, channel: 'plataforma', platform_url: 'https://w.com/j/6', owner_id: MEMBER_IDS.SO, offer: 'Z', verified_at: ago(4), created_at: ago(10) },
          // A7: proyecto abierto ya contactado: no está en frío
          { ...base, id: ID(7), name: 'A7', kind: 'proyecto_abierto', status: 'contactado', owner_id: MEMBER_IDS.SM, created_at: ago(10) },
          // A8: SM, en seguimiento
          { ...base, id: ID(8), name: 'A8', status: 'seguimiento_1', owner_id: MEMBER_IDS.SM, added_by: MEMBER_IDS.SM, created_at: ago(0.1) },
        ],
        contacts: [{ id: 'c1', account_id: ID(1), full_name: 'Decide', is_decision_maker: true }],
        activities: [
          { id: 'x1', account_id: ID(7), member_id: MEMBER_IDS.SM, type: 'cambio_estado', to_status: 'contactado', occurred_at: WEEK_START, summary: 's' },
          { id: 'x2', account_id: ID(8), member_id: MEMBER_IDS.SM, type: 'cambio_estado', to_status: 'contactado', occurred_at: JUST_BEFORE_WEEK, summary: 's' },
          { id: 'x3', account_id: ID(8), member_id: MEMBER_IDS.SM, type: 'cambio_estado', to_status: 'seguimiento_1', occurred_at: ago(0.1), summary: 's' },
          { id: 'x4', account_id: ID(7), member_id: MEMBER_IDS.JP, type: 'mensaje', to_status: null, occurred_at: ago(0.1), summary: 's' },
        ],
      };
    }

    it('forma completa y números sobre un conjunto armado a mano', async () => {
      await start(dataset());
      const body = (await get('/api/prospecting/summary').expect(200)).body;
      expect(body.deadline).toBe('2027-01-29');
      expect(body.goals).toEqual({ ready_per_member: 13, ready_total: 50, weekly_new_contacts: 3 });
      expect(body.members).toEqual([
        { member_id: MEMBER_IDS.JP, code: 'JP', full_name: 'Juan Pablo Rondón', color: '#2A7F86', owned_cold: 1, ready: 0, added_week: 1, contacted_week: 0 },
        { member_id: MEMBER_IDS.MO, code: 'MO', full_name: 'Michel Osorio', color: '#4E8A3A', owned_cold: 1, ready: 0, added_week: 0, contacted_week: 0 },
        { member_id: MEMBER_IDS.SM, code: 'SM', full_name: 'Santiago Muñoz', color: '#E8793A', owned_cold: 2, ready: 1, added_week: 2, contacted_week: 1 },
        { member_id: MEMBER_IDS.SO, code: 'SO', full_name: 'Sara Ortegón', color: '#3D5A8A', owned_cold: 1, ready: 1, added_week: 0, contacted_week: 0 },
      ]);
      expect(body.totals).toEqual({ cold: 6, ready: 2, unassigned_cold: 1, conflicts: 1 });
      expect(body.stale_open_projects.map((a: Row) => a.id)).toEqual([ID(4), ID(6)]);
      expect(body.stale_open_projects[1].owner.code).toBe('SO');
      expect(body.missing).toEqual([
        { key: 'senal', count: 1 },
        { key: 'linea', count: 2 },
        { key: 'canal', count: 3 },
        { key: 'responsable', count: 1 },
        { key: 'oferta', count: 2 },
        { key: 'decisor', count: 4 },
      ]);
      expect(body.message_check).toEqual({ window: 25, contacted: 2, conversations: 0, min_conversations: 3, alert: false });
    });

    it('la semana cambia a la medianoche de Bogotá (domingo 23:59 → lunes 00:00)', async () => {
      jest.setSystemTime(new Date(JUST_BEFORE_WEEK)); // aún domingo en Bogotá: la semana anterior
      await start(dataset());
      const body = (await get('/api/prospecting/summary').expect(200)).body;
      const sm = body.members.find((m: Row) => m.code === 'SM');
      // A2 (creada 04:59:59.999Z) y el contacto x2 caen en esta semana; A1/A8/x1 son "futuras"
      expect(sm.added_week).toBe(1);
      expect(sm.contacted_week).toBe(1);
      expect(body.members.find((m: Row) => m.code === 'JP').added_week).toBe(0);
    });

    describe('message_check', () => {
      /** n cuentas contactadas (una actividad cada una, la más reciente primero); las primeras `talking` respondieron. */
      function contacted(n: number, talking: number, extra: Row[] = [], extraActs: Row[] = []) {
        const accs: Row[] = [];
        const acts: Row[] = [];
        for (let i = 0; i < n; i++) {
          const id = randomUUID();
          accs.push({ id, name: `C${i}`, status: i < talking ? ['respondio', 'diagnostico', 'cotizacion', 'ganado'][i % 4] : 'seguimiento_2' });
          acts.push({ id: `m${i}`, account_id: id, member_id: MEMBER_IDS.SM, type: 'cambio_estado', to_status: 'contactado', summary: 's', occurred_at: ago(i + 1) });
        }
        return { accounts: [...accs, ...extra], activities: [...acts, ...extraActs] };
      }
      const check = async () => (await get('/api/prospecting/summary').expect(200)).body.message_check;

      it('24 contactadas sin respuestas: aún no alerta', async () => {
        await start(contacted(24, 0));
        expect(await check()).toEqual({ window: 25, contacted: 24, conversations: 0, min_conversations: 3, alert: false });
      });

      it('exactamente 25 con 2 conversaciones → alerta', async () => {
        await start(contacted(25, 2));
        expect(await check()).toEqual({ window: 25, contacted: 25, conversations: 2, min_conversations: 3, alert: true });
      });

      it('25 con 3 conversaciones → sin alerta', async () => {
        await start(contacted(25, 3));
        expect(await check()).toMatchObject({ contacted: 25, conversations: 3, alert: false });
      });

      it('solo las últimas 25 cuentas distintas: una más vieja que respondió no cuenta; repetir actividad no duplica', async () => {
        const old = { id: ID(77), name: 'Vieja', status: 'ganado' };
        const seed = contacted(25, 2, [old], [
          { id: 'old', account_id: ID(77), member_id: MEMBER_IDS.JP, type: 'cambio_estado', to_status: 'contactado', summary: 's', occurred_at: ago(60) },
        ]);
        // La cuenta más reciente vuelve a pasar a contactado (otra actividad): sigue siendo una sola cuenta.
        seed.activities.push({ ...seed.activities[0], id: 'again', occurred_at: ago(0.5) });
        await start(seed);
        expect(await check()).toMatchObject({ contacted: 25, conversations: 2, alert: true });
      });
    });
  });
});
