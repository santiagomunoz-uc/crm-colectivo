import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { LEAD_STATUSES, PROJECT_STATUSES } from '../src/common/enums';
import { AUTH, buildApp } from './helpers/app-projects';
import { FakeSupabase, freezeTime, MEMBER_IDS, Row } from './helpers/fake-supabase-projects';

// "Ahora" = 22-dic-2026 10:00 Bogotá. Mes Bogotá: [2026-12-01T05:00Z, 2027-01-01T05:00Z). Fin de hoy: 2026-12-23T04:59:59.999Z
const NOW = '2026-12-22T15:00:00.000Z';

describe('GET /api/dashboard (e2e)', () => {
  let fake: FakeSupabase;
  let app: INestApplication;
  const get = async () => (await request(app.getHttpServer()).get('/api/dashboard').set(AUTH).expect(200)).body;

  beforeEach(async () => {
    freezeTime(NOW);
    fake = new FakeSupabase();
    app = await buildApp(fake);
  });

  afterEach(async () => {
    await app.close();
    jest.useRealTimers();
  });

  const account = (name: string, over: Row = {}) => fake.insert('accounts', { name, ...over })[0];
  const change = (account_id: string | null, to_status: string | null, occurred_at: string, type = 'cambio_estado') =>
    fake.insert('activities', { account_id, to_status, occurred_at, type, summary: 's' })[0];

  it('401 sin token', async () => {
    await request(app.getHttpServer()).get('/api/dashboard').expect(401);
  });

  it('BD vacía: forma completa con ceros', async () => {
    const body = await get();
    expect(Object.keys(body).sort()).toEqual(
      ['followups_due', 'funnel_month', 'hours_month_by_member', 'pipeline', 'projects_by_status', 'top_priority', 'totals'].sort(),
    );
    expect(body.pipeline).toEqual(LEAD_STATUSES.map((status) => ({ status, count: 0 })));
    expect(body.projects_by_status).toEqual(PROJECT_STATUSES.map((status) => ({ status, count: 0 })));
    expect(body.funnel_month).toEqual({
      contacted: 0,
      diagnostics: 0,
      quotes: 0,
      won: 0,
      goals: { contacted: 50, diagnostics: 10, quotes: 3, won: 1 },
    });
    expect(body.followups_due).toEqual([]);
    expect(body.top_priority).toEqual([]);
    expect(body.hours_month_by_member).toEqual([
      { member_id: MEMBER_IDS.JP, code: 'JP', full_name: 'Juan Pablo Rondón', hours: 0 },
      { member_id: MEMBER_IDS.MO, code: 'MO', full_name: 'Michel Osorio', hours: 0 },
      { member_id: MEMBER_IDS.SM, code: 'SM', full_name: 'Santiago Muñoz', hours: 0 },
      { member_id: MEMBER_IDS.SO, code: 'SO', full_name: 'Sara Ortegón', hours: 0 },
    ]);
    expect(body.totals).toEqual({ accounts: 0, open_projects: 0, revenue_cop: 0 });
  });

  it('pipeline cuenta todos los lead_status en orden, incluidos ceros', async () => {
    ['frio', 'frio', 'frio', 'contactado', 'ganado', 'descartado'].forEach((status, i) => account(`A${i}`, { status }));
    const { pipeline, totals } = await get();
    expect(pipeline.map((p: Row) => p.status)).toEqual([...LEAD_STATUSES]);
    const count = Object.fromEntries(pipeline.map((p: Row) => [p.status, p.count]));
    expect(count).toMatchObject({ frio: 3, contactado: 1, ganado: 1, descartado: 1, seguimiento_1: 0, cotizacion: 0 });
    expect(totals.accounts).toBe(6);
  });

  describe('funnel_month', () => {
    it('cuenta cuentas distintas por estado destino, solo cambio_estado del mes Bogotá', async () => {
      const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((n) => account(n));
      change(a.id, 'contactado', '2026-12-02T12:00:00.000Z');
      change(a.id, 'contactado', '2026-12-10T12:00:00.000Z'); // repetido: no infla
      change(b.id, 'contactado', '2026-12-01T05:00:00.000Z'); // 00:00 del 1-dic Bogotá: entra
      change(c.id, 'diagnostico', '2026-12-05T12:00:00.000Z');
      change(c.id, 'cotizacion', '2026-12-06T12:00:00.000Z');
      change(c.id, 'ganado', '2026-12-07T12:00:00.000Z');
      change(d.id, 'respondio', '2026-12-07T12:00:00.000Z'); // no es etapa del embudo
      // fuera del mes / tipo
      change(d.id, 'contactado', '2026-12-01T04:59:59.999Z'); // 30-nov 23:59 Bogotá
      change(d.id, 'contactado', '2026-12-01T00:00:00.000Z'); // medianoche UTC = 30-nov 19:00 Bogotá
      change(d.id, 'diagnostico', '2027-01-01T05:00:00.000Z'); // 1-ene Bogotá
      change(d.id, 'cotizacion', '2026-12-10T12:00:00.000Z', 'nota'); // no es cambio_estado
      change(null, null, '2026-12-10T12:00:00.000Z'); // cambio de estado de proyecto (sin to_status)

      const { funnel_month } = await get();
      expect(funnel_month).toEqual({
        contacted: 2,
        diagnostics: 1,
        quotes: 1,
        won: 1,
        goals: { contacted: 50, diagnostics: 10, quotes: 3, won: 1 },
      });
    });

    it('a las 23:59 Bogotá del último día del mes cuenta ese mes (no el siguiente)', async () => {
      freezeTime('2026-12-01T04:59:00.000Z'); // 30-nov 23:59 Bogotá
      const a = account('a');
      change(a.id, 'contactado', '2026-11-15T12:00:00.000Z');
      change(a.id, 'ganado', '2026-12-01T05:00:00.000Z'); // ya es diciembre
      const { funnel_month } = await get();
      expect(funnel_month).toMatchObject({ contacted: 1, won: 0 });
    });

    it('integración: POST /accounts/:id/status alimenta el embudo del mes', async () => {
      const a = account('a');
      await request(app.getHttpServer()).post(`/api/accounts/${a.id}/status`).set(AUTH).send({ status: 'contactado' }).expect(201);
      expect((await get()).funnel_month.contacted).toBe(1);
    });
  });

  describe('followups_due', () => {
    it('next_followup_at ≤ fin de hoy (Bogotá), ascendente, con owner', async () => {
      account('vencida', { next_followup_at: '2026-12-20T12:00:00.000Z', owner_id: MEMBER_IDS.JP, status: 'contactado' });
      account('hoy 23:59', { next_followup_at: '2026-12-23T04:59:00.000Z' });
      account('mañana 00:00', { next_followup_at: '2026-12-23T05:00:00.000Z' });
      account('sin fecha', { next_followup_at: null });
      account('hoy temprano', { next_followup_at: '2026-12-22T13:00:00.000Z' });

      const { followups_due } = await get();
      expect(followups_due.map((a: Row) => a.name)).toEqual(['vencida', 'hoy temprano', 'hoy 23:59']);
      expect(followups_due[0].owner).toMatchObject({ id: MEMBER_IDS.JP, code: 'JP' });
      expect(followups_due[1].owner).toBeNull();
    });

    it('a medianoche UTC (19:00 Bogotá) "hoy" sigue siendo el día Bogotá', async () => {
      freezeTime('2026-12-23T00:00:00.000Z'); // 22-dic 19:00 Bogotá
      account('hoy 23:00', { next_followup_at: '2026-12-23T04:00:00.000Z' });
      account('mañana', { next_followup_at: '2026-12-23T06:00:00.000Z' });
      expect((await get()).followups_due.map((a: Row) => a.name)).toEqual(['hoy 23:00']);
    });

    it('máximo 20, los más antiguos primero', async () => {
      for (let i = 0; i < 25; i++) {
        account(`c${String(i).padStart(2, '0')}`, { next_followup_at: new Date(Date.UTC(2026, 11, 1, i)).toISOString() });
      }
      const { followups_due } = await get();
      expect(followups_due).toHaveLength(20);
      expect(followups_due[0].name).toBe('c00');
      expect(followups_due[19].name).toBe('c19');
    });
  });

  describe('top_priority', () => {
    it('priority no nula, excluye ganado/perdido/descartado; orden priority asc, luego name', async () => {
      account('Zeta', { priority: 1, status: 'frio', owner_id: MEMBER_IDS.MO });
      account('Alfa', { priority: 1, status: 'contactado' });
      account('Beta', { priority: 3, status: 'cotizacion' });
      account('Ganada', { priority: 2, status: 'ganado' });
      account('Perdida', { priority: 2, status: 'perdido' });
      account('Descartada', { priority: 2, status: 'descartado' });
      account('Sin prioridad', { priority: null, status: 'frio' });

      const { top_priority } = await get();
      expect(top_priority.map((a: Row) => a.name)).toEqual(['Alfa', 'Zeta', 'Beta']);
      expect(top_priority[1].owner.code).toBe('MO');
    });
  });

  describe('proyectos', () => {
    it('projects_by_status con ceros; totals.open_projects excluye cerrado/cancelado; revenue excluye cancelado', async () => {
      fake.insert('projects', [
        { name: 'p1', status: 'en_curso', amount_cop: 1_000_000 },
        { name: 'p2', status: 'en_curso', amount_cop: '500000.50' }, // numeric como string
        { name: 'p3', status: 'cerrado', amount_cop: 2_000_000 }, // cuenta en revenue, no en abiertos
        { name: 'p4', status: 'cancelado', amount_cop: 9_000_000 }, // ni revenue ni abiertos
        { name: 'p5', status: 'propuesta', amount_cop: null },
        { name: 'p6', status: 'entregado', amount_cop: 300_000 },
      ]);
      const { projects_by_status, totals } = await get();
      expect(projects_by_status.map((p: Row) => p.status)).toEqual([...PROJECT_STATUSES]);
      const count = Object.fromEntries(projects_by_status.map((p: Row) => [p.status, p.count]));
      expect(count).toEqual({
        propuesta: 1,
        anticipo_pendiente: 0,
        en_curso: 2,
        revision: 0,
        entregado: 1,
        soporte: 0,
        cerrado: 1,
        cancelado: 1,
      });
      expect(totals.open_projects).toBe(4);
      expect(totals.revenue_cop).toBe(3_800_000.5);
    });

    it('hours_month_by_member suma horas del mes Bogotá (worked_on), los 4 integrantes por code, 2 decimales', async () => {
      const [p] = fake.insert('projects', { name: 'p' });
      const entry = (member_id: string, hours: number | string, worked_on: string) =>
        fake.insert('time_entries', { project_id: p.id, member_id, hours, worked_on });
      entry(MEMBER_IDS.SM, 0.1, '2026-12-01');
      entry(MEMBER_IDS.SM, 0.2, '2026-12-31');
      entry(MEMBER_IDS.SM, '3.00', '2026-12-15');
      entry(MEMBER_IDS.SO, 8, '2026-12-22');
      entry(MEMBER_IDS.SO, 5, '2026-11-30'); // mes anterior
      entry(MEMBER_IDS.MO, 4, '2027-01-01'); // mes siguiente

      const { hours_month_by_member } = await get();
      expect(hours_month_by_member).toEqual([
        { member_id: MEMBER_IDS.JP, code: 'JP', full_name: 'Juan Pablo Rondón', hours: 0 },
        { member_id: MEMBER_IDS.MO, code: 'MO', full_name: 'Michel Osorio', hours: 0 },
        { member_id: MEMBER_IDS.SM, code: 'SM', full_name: 'Santiago Muñoz', hours: 3.3 },
        { member_id: MEMBER_IDS.SO, code: 'SO', full_name: 'Sara Ortegón', hours: 8 },
      ]);
    });

    it('el filtro de horas del mes usa fechas Bogotá (YYYY-MM-01) y el del embudo instantes UTC', async () => {
      await get();
      const te = fake.calls.find((c) => c.table === 'time_entries')!;
      expect(te.filters).toEqual(['worked_on=gte.2026-12-01', 'worked_on=lt.2027-01-01']);
      const act = fake.calls.find((c) => c.table === 'activities')!;
      expect(act.filters).toEqual(
        expect.arrayContaining(['occurred_at=gte.2026-12-01T05:00:00.000Z', 'occurred_at=lt.2027-01-01T05:00:00.000Z']),
      );
    });
  });

  it('500 si una consulta falla', async () => {
    fake.failNext('time_entries', { code: '57014', message: 'timeout' });
    await request(app.getHttpServer()).get('/api/dashboard').set(AUTH).expect(500);
  });
});

describe('catálogos (e2e)', () => {
  let fake: FakeSupabase;
  let app: INestApplication;
  const get = async (path: string) => (await request(app.getHttpServer()).get(path).set(AUTH).expect(200)).body;

  beforeEach(async () => {
    fake = new FakeSupabase();
    app = await buildApp(fake);
  });
  afterEach(() => app.close());

  it('GET /api/members: los 4 integrantes ordenados por code', async () => {
    const body = await get('/api/members');
    expect(body.map((m: Row) => m.code)).toEqual(['JP', 'MO', 'SM', 'SO']);
    expect(body[0]).toMatchObject({ full_name: 'Juan Pablo Rondón', role: 'Proyectos y comercial', color: '#2A7F86' });
  });

  it('GET /api/service-lines: 6 líneas ordenadas por id', async () => {
    const body = await get('/api/service-lines');
    expect(body.map((l: Row) => l.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(body[5]).toEqual({ id: 6, name: 'Línea abierta', color: '#6B7A99' });
  });

  it('GET /api/templates: message_templates ordenadas por audience y name', async () => {
    const body = await get('/api/templates');
    expect(body.map((t: Row) => `${t.audience}/${t.name}`)).toEqual(['general/Primer contacto', 'taller/Alfa', 'taller/Zeta']);
  });

  it.each(['/api/members', '/api/service-lines', '/api/templates'])('%s exige token (401)', async (path) => {
    await request(app.getHttpServer()).get(path).expect(401);
  });

  it.each([
    ['/api/members', 'members'],
    ['/api/service-lines', 'service_lines'],
    ['/api/templates', 'message_templates'],
  ])('%s → 500 si la BD falla', async (path, table) => {
    // members también lo usa el guard (select id por auth_user_id): fallar solo el listado (2ª consulta)
    if (table === 'members') {
      const orig = fake.takeFailure.bind(fake);
      let n = 0;
      fake.takeFailure = (t: string, op: string) =>
        t === 'members' && ++n === 2 ? { code: '57014', message: 'timeout' } : orig(t, op);
    } else fake.failNext(table, { code: '57014', message: 'timeout' });
    await request(app.getHttpServer()).get(path).set(AUTH).expect(500);
  });

  it('lista vacía devuelve []', async () => {
    fake.tables.message_templates = [];
    expect(await get('/api/templates')).toEqual([]);
  });
});
