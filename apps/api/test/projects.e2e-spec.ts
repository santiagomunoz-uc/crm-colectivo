import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AUTH, buildApp } from './helpers/app-projects';
import { FakeSupabase, freezeTime, MEMBER_IDS, Row } from './helpers/fake-supabase-projects';

const UNKNOWN = '99999999-9999-4999-8999-999999999999';

describe('Projects API (e2e)', () => {
  let fake: FakeSupabase;
  let app: INestApplication;
  let http: () => any;
  let acme: Row;
  let otra: Row;

  beforeEach(async () => {
    freezeTime('2026-12-22T15:00:00.000Z'); // 10:00 Bogotá
    fake = new FakeSupabase();
    [acme, otra] = fake.insert('accounts', [
      { name: 'Acme Ltda', status: 'ganado' },
      { name: 'Otra SAS', status: 'cotizacion' },
    ]);
    app = await buildApp(fake);
    http = () => request(app.getHttpServer());
  });

  afterEach(async () => {
    await app.close();
    jest.useRealTimers();
  });

  const seedProject = (over: Row = {}) => fake.insert('projects', { name: 'Proyecto base', ...over })[0];
  const activities = () => fake.tables.activities;

  describe('auth', () => {
    it('401 sin token y con token inválido', async () => {
      await http().get('/api/projects').expect(401);
      await http().get('/api/projects').set('Authorization', 'Bearer nope').expect(401);
    });
  });

  describe('GET /api/projects', () => {
    it('incluye account (id, name), lead y progress; no expone project_tasks; orden created_at desc', async () => {
      const p1 = seedProject({ name: 'Viejo', account_id: acme.id, lead_id: MEMBER_IDS.SO, created_at: '2026-11-01T00:00:00.000Z' });
      const p2 = seedProject({ name: 'Nuevo', created_at: '2026-12-01T00:00:00.000Z' });
      fake.insert('project_tasks', [
        { project_id: p1.id, title: 'a', status: 'hecho' },
        { project_id: p1.id, title: 'b', status: 'pendiente' },
        { project_id: p1.id, title: 'c', status: 'hecho' },
      ]);

      const res = await http().get('/api/projects').set(AUTH).expect(200);
      expect(res.body.map((p: Row) => p.name)).toEqual(['Nuevo', 'Viejo']);
      const [nuevo, viejo] = res.body;
      expect(viejo.account).toEqual({ id: acme.id, name: 'Acme Ltda' });
      expect(viejo.lead).toMatchObject({ id: MEMBER_IDS.SO, code: 'SO' });
      expect(viejo.progress).toEqual({ done: 2, total: 3, ratio: 0.67 });
      expect(viejo).not.toHaveProperty('project_tasks');
      expect(nuevo.id).toBe(p2.id);
      expect(nuevo.account).toBeNull();
      expect(nuevo.lead).toBeNull();
      expect(nuevo.progress).toEqual({ done: 0, total: 0, ratio: 0 });
    });

    it('filtra por status, lead_id y account_id (combinables)', async () => {
      seedProject({ name: 'A', status: 'en_curso', lead_id: MEMBER_IDS.JP, account_id: acme.id });
      seedProject({ name: 'B', status: 'en_curso', lead_id: MEMBER_IDS.SM, account_id: otra.id });
      seedProject({ name: 'C', status: 'cerrado', lead_id: MEMBER_IDS.JP, account_id: acme.id });

      const names = async (qs: string) =>
        (await http().get(`/api/projects?${qs}`).set(AUTH).expect(200)).body.map((p: Row) => p.name).sort();

      expect(await names('status=en_curso')).toEqual(['A', 'B']);
      expect(await names(`lead_id=${MEMBER_IDS.JP}`)).toEqual(['A', 'C']);
      expect(await names(`account_id=${otra.id}`)).toEqual(['B']);
      expect(await names(`status=cerrado&account_id=${acme.id}`)).toEqual(['C']);
      expect(await names(`status=revision`)).toEqual([]);
    });

    it('400 con filtros inválidos', async () => {
      await http().get('/api/projects?status=volando').set(AUTH).expect(400);
      await http().get('/api/projects?lead_id=no-uuid').set(AUTH).expect(400);
      await http().get('/api/projects?account_id=123').set(AUTH).expect(400);
    });

    it('500 si la BD falla con un error no mapeado', async () => {
      fake.failNext('projects', { code: '57014', message: 'timeout' });
      await http().get('/api/projects').set(AUTH).expect(500);
    });
  });

  describe('GET /api/projects/:id', () => {
    it('detalle con account completa, lead, sold_by, tasks (por position), time_entries (desc, con member), split, quote, progress', async () => {
      const p = seedProject({
        name: 'Flota',
        account_id: acme.id,
        lead_id: MEMBER_IDS.SO,
        sold_by_id: MEMBER_IDS.SO,
        amount_cop: 1_100_000,
        platform_fee_cop: 100_000,
        estimated_hours: 25,
        hourly_rate_cop: 42000,
        direct_costs_cop: 0,
      });
      fake.insert('project_tasks', [
        { project_id: p.id, title: 'segunda', position: 1, status: 'hecho', assignee_id: MEMBER_IDS.MO },
        { project_id: p.id, title: 'primera', position: 0 },
      ]);
      fake.insert('time_entries', [
        { project_id: p.id, member_id: MEMBER_IDS.SO, hours: 12, worked_on: '2026-12-01' },
        { project_id: p.id, member_id: MEMBER_IDS.MO, hours: 12, worked_on: '2026-12-10' },
        { project_id: p.id, member_id: MEMBER_IDS.SO, hours: 8, worked_on: '2026-12-05' },
      ]);

      const { body } = await http().get(`/api/projects/${p.id}`).set(AUTH).expect(200);
      expect(body.account).toMatchObject({ id: acme.id, name: 'Acme Ltda', status: 'ganado' });
      expect(body.lead.code).toBe('SO');
      expect(body.sold_by.code).toBe('SO');
      expect(body.tasks.map((t: Row) => t.title)).toEqual(['primera', 'segunda']);
      expect(body.tasks[1].assignee.code).toBe('MO');
      expect(body.tasks[0].assignee).toBeNull();
      expect(body.time_entries.map((t: Row) => t.worked_on)).toEqual(['2026-12-10', '2026-12-05', '2026-12-01']);
      expect(body.time_entries[0].member).toMatchObject({ id: MEMBER_IDS.MO, code: 'MO', full_name: 'Michel Osorio' });
      expect(body.progress).toEqual({ done: 1, total: 2, ratio: 0.5 });

      expect(body.quote).toEqual({
        estimated_hours: 25,
        hourly_rate_cop: 42000,
        contingency: 1.2,
        direct_costs_cop: 0,
        total_cop: 1_260_000,
        urgent_total_cop: 1_638_000,
      });

      expect(body.split).toMatchObject({
        net_cop: 1_000_000,
        fund_cop: 100_000,
        commercial_cop: 100_000,
        commercial_member_id: MEMBER_IDS.SO,
        execution_cop: 800_000,
        total_hours: 32,
      });
      // los 4 integrantes, ordenados por code (members.list)
      expect(body.split.by_member.map((m: Row) => m.code)).toEqual(['JP', 'MO', 'SM', 'SO']);
      const so = body.split.by_member.find((m: Row) => m.code === 'SO');
      expect(so).toEqual({
        member_id: MEMBER_IDS.SO,
        code: 'SO',
        full_name: 'Sara Ortegón',
        hours: 20,
        execution_cop: 500_000,
        commercial_cop: 100_000,
        total_cop: 600_000,
      });
    });

    it('proyecto sin tareas ni horas ni monto', async () => {
      const p = seedProject();
      const { body } = await http().get(`/api/projects/${p.id}`).set(AUTH).expect(200);
      expect(body.tasks).toEqual([]);
      expect(body.time_entries).toEqual([]);
      expect(body.account).toBeNull();
      expect(body.sold_by).toBeNull();
      expect(body.split).toMatchObject({ net_cop: 0, total_hours: 0, commercial_member_id: null });
      expect(body.quote).toMatchObject({ estimated_hours: 0, hourly_rate_cop: 42000, total_cop: 0 });
    });

    it('404 si no existe, 400 si el id no es uuid', async () => {
      await http().get(`/api/projects/${UNKNOWN}`).set(AUTH).expect(404);
      await http().get('/api/projects/abc').set(AUTH).expect(400);
    });
  });

  describe('POST /api/projects', () => {
    it('crea con solo name (sin cuenta) y aplica defaults', async () => {
      const { body } = await http().post('/api/projects').set(AUTH).send({ name: 'Interno' }).expect(201);
      expect(body).toMatchObject({
        name: 'Interno',
        status: 'propuesta',
        package: 'a_medida',
        billing: 'proyecto_cerrado',
        hourly_rate_cop: 42000,
        account_id: null,
        account: null,
        lead: null,
        delivered_at: null,
      });
      expect(fake.tables.projects).toHaveLength(1);
    });

    it('crea con cuenta y lead embebidos', async () => {
      const { body } = await http()
        .post('/api/projects')
        .set(AUTH)
        .send({
          name: 'Taller',
          account_id: acme.id,
          lead_id: MEMBER_IDS.JP,
          package: 'taller_en_regla',
          service_line_ids: [4, 1, 2],
          hourly_rate_cop: 42000,
          amount_cop: 2_000_000,
        })
        .expect(201);
      expect(body.account).toEqual({ id: acme.id, name: 'Acme Ltda' });
      expect(body.lead.code).toBe('JP');
      expect(body.service_line_ids).toEqual([4, 1, 2]);
    });

    it('whitelist: descarta campos desconocidos (no deja fijar id)', async () => {
      const { body } = await http()
        .post('/api/projects')
        .set(AUTH)
        .send({ name: 'X', id: UNKNOWN, hackeo: true })
        .expect(201);
      expect(body.id).not.toBe(UNKNOWN);
      expect(body).not.toHaveProperty('hackeo');
    });

    it.each([
      ['sin name', {}],
      ['name vacío', { name: '' }],
      ['tarifa bajo el mínimo (41.999)', { name: 'X', hourly_rate_cop: 41999 }],
      ['tarifa como string', { name: 'X', hourly_rate_cop: '50000' }],
      ['monto negativo', { name: 'X', amount_cop: -1 }],
      ['comisión negativa', { name: 'X', platform_fee_cop: -5 }],
      ['horas estimadas negativas', { name: 'X', estimated_hours: -1 }],
      ['línea de servicio 7', { name: 'X', service_line_ids: [1, 7] }],
      ['línea de servicio 0', { name: 'X', service_line_ids: [0] }],
      ['status inexistente', { name: 'X', status: 'pausado' }],
      ['paquete inexistente', { name: 'X', package: 'premium' }],
      ['account_id no uuid', { name: 'X', account_id: 'acme' }],
      ['fecha inválida', { name: 'X', due_date: 'mañana' }],
    ])('400: %s', async (_label, body) => {
      await http().post('/api/projects').set(AUTH).send(body).expect(400);
      expect(fake.tables.projects).toHaveLength(0);
    });

    it('acepta exactamente la tarifa mínima 42.000', async () => {
      await http().post('/api/projects').set(AUTH).send({ name: 'X', hourly_rate_cop: 42000 }).expect(201);
    });

    it('400 si la cuenta no existe (FK)', async () => {
      await http().post('/api/projects').set(AUTH).send({ name: 'X', account_id: UNKNOWN }).expect(400);
    });

    it('creado ya como entregado: delivered_at = hoy en Bogotá', async () => {
      freezeTime('2026-12-23T03:30:00.000Z'); // 22:30 del 22 en Bogotá
      const { body } = await http().post('/api/projects').set(AUTH).send({ name: 'X', status: 'entregado' }).expect(201);
      expect(body.delivered_at).toBe('2026-12-22');
    });

    it('creado como entregado con delivered_at explícito lo respeta', async () => {
      const { body } = await http()
        .post('/api/projects')
        .set(AUTH)
        .send({ name: 'X', status: 'entregado', delivered_at: '2026-12-01' })
        .expect(201);
      expect(body.delivered_at).toBe('2026-12-01');
    });
  });

  describe('PATCH /api/projects/:id', () => {
    it('edición parcial devuelve la forma corta (account, lead) sin pisar otros campos', async () => {
      const p = seedProject({ name: 'Original', amount_cop: 500_000, account_id: acme.id });
      const { body } = await http()
        .patch(`/api/projects/${p.id}`)
        .set(AUTH)
        .send({ name: 'Renombrado', lead_id: MEMBER_IDS.MO })
        .expect(200);
      expect(body).toMatchObject({ name: 'Renombrado', amount_cop: 500_000, account: { id: acme.id, name: 'Acme Ltda' } });
      expect(body.lead.code).toBe('MO');
      expect(activities()).toHaveLength(0);
    });

    it('permite poner a null campos opcionales (desvincular cuenta)', async () => {
      const p = seedProject({ account_id: acme.id });
      const { body } = await http().patch(`/api/projects/${p.id}`).set(AUTH).send({ account_id: null }).expect(200);
      expect(body.account_id).toBeNull();
      expect(body.account).toBeNull();
    });

    it('cuerpo vacío devuelve el proyecto sin cambios', async () => {
      const p = seedProject({ name: 'Igual' });
      const { body } = await http().patch(`/api/projects/${p.id}`).set(AUTH).send({}).expect(200);
      expect(body.name).toBe('Igual');
    });

    it('cambiar status por PATCH aplica la misma lógica que /status (actividad + delivered_at)', async () => {
      freezeTime('2026-12-23T03:30:00.000Z'); // 22:30 del 22 en Bogotá
      const p = seedProject({ name: 'Flota', status: 'revision', account_id: acme.id });
      const { body } = await http()
        .patch(`/api/projects/${p.id}`)
        .set(AUTH)
        .send({ status: 'entregado', final_paid: true })
        .expect(200);
      expect(body).toMatchObject({ status: 'entregado', delivered_at: '2026-12-22', final_paid: true });
      expect(activities()).toHaveLength(1);
      expect(activities()[0]).toMatchObject({
        type: 'cambio_estado',
        project_id: p.id,
        account_id: acme.id,
        member_id: MEMBER_IDS.SM,
        summary: 'Proyecto «Flota»: Revisión → Entregado',
      });
    });

    it('PATCH con el mismo status no registra actividad', async () => {
      const p = seedProject({ status: 'en_curso' });
      await http().patch(`/api/projects/${p.id}`).set(AUTH).send({ status: 'en_curso' }).expect(200);
      expect(activities()).toHaveLength(0);
    });

    it('400 si la tarifa queda bajo el mínimo; 404 si no existe', async () => {
      const p = seedProject();
      await http().patch(`/api/projects/${p.id}`).set(AUTH).send({ hourly_rate_cop: 30000 }).expect(400);
      await http().patch(`/api/projects/${UNKNOWN}`).set(AUTH).send({ name: 'X' }).expect(404);
      await http().patch(`/api/projects/${UNKNOWN}`).set(AUTH).send({ status: 'en_curso' }).expect(404);
      await http().patch(`/api/projects/${UNKNOWN}`).set(AUTH).send({}).expect(404);
    });
  });

  describe('DELETE /api/projects/:id', () => {
    it('borra (en cascada tareas y horas) y luego 404', async () => {
      const p = seedProject();
      fake.insert('project_tasks', { project_id: p.id, title: 't' });
      fake.insert('time_entries', { project_id: p.id, member_id: MEMBER_IDS.SM, hours: 2 });
      const { body } = await http().delete(`/api/projects/${p.id}`).set(AUTH).expect(200);
      expect(body).toEqual({ ok: true, id: p.id });
      expect(fake.tables.projects).toHaveLength(0);
      expect(fake.tables.project_tasks).toHaveLength(0);
      expect(fake.tables.time_entries).toHaveLength(0);
      await http().delete(`/api/projects/${p.id}`).set(AUTH).expect(404);
    });
  });

  describe('POST /api/projects/:id/status', () => {
    it('registra actividad cambio_estado con resumen y nota recortada', async () => {
      const p = seedProject({ name: 'Llave', status: 'anticipo_pendiente', account_id: otra.id });
      const { body } = await http()
        .post(`/api/projects/${p.id}/status`)
        .set(AUTH)
        .send({ status: 'en_curso', note: '  Pagaron el 50 %  ' })
        .expect(201);
      expect(body).toMatchObject({ id: p.id, status: 'en_curso', delivered_at: null, account: { id: otra.id } });
      expect(activities()).toHaveLength(1);
      expect(activities()[0]).toMatchObject({
        type: 'cambio_estado',
        project_id: p.id,
        account_id: otra.id,
        member_id: MEMBER_IDS.SM,
        summary: 'Proyecto «Llave»: Anticipo pendiente → En curso. Pagaron el 50 %',
        occurred_at: '2026-12-22T15:00:00.000Z',
      });
    });

    it('nota vacía o solo espacios no agrega punto', async () => {
      const p = seedProject({ name: 'P', status: 'entregado' });
      await http().post(`/api/projects/${p.id}/status`).set(AUTH).send({ status: 'soporte', note: '   ' }).expect(201);
      expect(activities()[0].summary).toBe('Proyecto «P»: Entregado → Soporte (15 días)');
    });

    it('proyecto sin cuenta: la actividad queda con account_id null', async () => {
      const p = seedProject({ name: 'Interno' });
      await http().post(`/api/projects/${p.id}/status`).set(AUTH).send({ status: 'cancelado' }).expect(201);
      expect(activities()[0]).toMatchObject({ account_id: null, project_id: p.id });
    });

    it.each([
      ['22:30 Bogotá (03:30 UTC del día siguiente)', '2026-12-23T03:30:00.000Z', '2026-12-22'],
      ['00:00 Bogotá', '2026-12-23T05:00:00.000Z', '2026-12-23'],
      ['23:59:59 Bogotá del 31-dic', '2027-01-01T04:59:59.000Z', '2026-12-31'],
    ])('entregado a las %s → delivered_at = fecha Bogotá', async (_l, iso, expected) => {
      freezeTime(iso);
      const p = seedProject({ status: 'revision' });
      const { body } = await http().post(`/api/projects/${p.id}/status`).set(AUTH).send({ status: 'entregado' }).expect(201);
      expect(body.delivered_at).toBe(expected);
    });

    it('otros estados no tocan delivered_at', async () => {
      const p = seedProject({ status: 'entregado', delivered_at: '2026-12-01' });
      const { body } = await http().post(`/api/projects/${p.id}/status`).set(AUTH).send({ status: 'cerrado' }).expect(201);
      expect(body.delivered_at).toBe('2026-12-01');
    });

    it('400 status inválido o faltante; 404 proyecto inexistente', async () => {
      const p = seedProject();
      await http().post(`/api/projects/${p.id}/status`).set(AUTH).send({ status: 'ganado' }).expect(400);
      await http().post(`/api/projects/${p.id}/status`).set(AUTH).send({}).expect(400);
      await http().post(`/api/projects/${UNKNOWN}/status`).set(AUTH).send({ status: 'en_curso' }).expect(404);
      expect(activities()).toHaveLength(0);
    });

    it('si el usuario no tiene auth_user_id vinculado de otra forma, member_id es el resuelto por el guard', async () => {
      // El guard vincula por email en el primer acceso; luego memberIdForUser lo encuentra.
      fake.tables.members.find((m) => m.code === 'SM')!.auth_user_id = null;
      const p = seedProject();
      await http().post(`/api/projects/${p.id}/status`).set(AUTH).send({ status: 'en_curso' }).expect(201);
      expect(activities()[0].member_id).toBe(MEMBER_IDS.SM);
    });
  });

  describe('tareas', () => {
    it('POST /projects/:id/tasks asigna position = cantidad de tareas existentes', async () => {
      const p = seedProject();
      const a = await http().post(`/api/projects/${p.id}/tasks`).set(AUTH).send({ title: 'Visita' }).expect(201);
      const b = await http()
        .post(`/api/projects/${p.id}/tasks`)
        .set(AUTH)
        .send({ title: 'Informe', assignee_id: MEMBER_IDS.MO, due_date: '2027-01-10' })
        .expect(201);
      expect(a.body).toMatchObject({ project_id: p.id, title: 'Visita', status: 'pendiente', position: 0 });
      expect(b.body).toMatchObject({ position: 1, assignee_id: MEMBER_IDS.MO, due_date: '2027-01-10' });
    });

    it('respeta position explícita (incluido 0)', async () => {
      const p = seedProject();
      fake.insert('project_tasks', { project_id: p.id, title: 'x', position: 0 });
      const { body } = await http().post(`/api/projects/${p.id}/tasks`).set(AUTH).send({ title: 'y', position: 0 }).expect(201);
      expect(body.position).toBe(0);
    });

    it('400 título vacío / status inválido / position negativa; 404 proyecto inexistente', async () => {
      const p = seedProject();
      await http().post(`/api/projects/${p.id}/tasks`).set(AUTH).send({}).expect(400);
      await http().post(`/api/projects/${p.id}/tasks`).set(AUTH).send({ title: '' }).expect(400);
      await http().post(`/api/projects/${p.id}/tasks`).set(AUTH).send({ title: 't', status: 'listo' }).expect(400);
      await http().post(`/api/projects/${p.id}/tasks`).set(AUTH).send({ title: 't', position: -1 }).expect(400);
      await http().post(`/api/projects/${UNKNOWN}/tasks`).set(AUTH).send({ title: 't' }).expect(404);
      expect(fake.tables.project_tasks).toHaveLength(0);
    });

    it('PATCH /tasks/:id marca hecho y se refleja en progress; cuerpo vacío devuelve la tarea', async () => {
      const p = seedProject();
      const [t] = fake.insert('project_tasks', { project_id: p.id, title: 'x' });
      const { body } = await http().patch(`/api/tasks/${t.id}`).set(AUTH).send({ status: 'hecho' }).expect(200);
      expect(body).toMatchObject({ id: t.id, status: 'hecho' });
      const same = await http().patch(`/api/tasks/${t.id}`).set(AUTH).send({}).expect(200);
      expect(same.body.status).toBe('hecho');
      const list = await http().get('/api/projects').set(AUTH).expect(200);
      expect(list.body[0].progress).toEqual({ done: 1, total: 1, ratio: 1 });
    });

    it('PATCH /tasks/:id 404 / 400', async () => {
      await http().patch(`/api/tasks/${UNKNOWN}`).set(AUTH).send({ title: 'x' }).expect(404);
      await http().patch(`/api/tasks/${UNKNOWN}`).set(AUTH).send({}).expect(404);
      await http().patch('/api/tasks/nope').set(AUTH).send({ title: 'x' }).expect(400);
      const p = seedProject();
      const [t] = fake.insert('project_tasks', { project_id: p.id, title: 'x' });
      await http().patch(`/api/tasks/${t.id}`).set(AUTH).send({ status: 'listo' }).expect(400);
    });

    it('DELETE /tasks/:id y luego 404', async () => {
      const p = seedProject();
      const [t] = fake.insert('project_tasks', { project_id: p.id, title: 'x' });
      expect((await http().delete(`/api/tasks/${t.id}`).set(AUTH).expect(200)).body).toEqual({ ok: true, id: t.id });
      await http().delete(`/api/tasks/${t.id}`).set(AUTH).expect(404);
    });
  });

  describe('horas', () => {
    it('POST /projects/:id/time-entries crea con member embebido', async () => {
      const p = seedProject();
      const { body } = await http()
        .post(`/api/projects/${p.id}/time-entries`)
        .set(AUTH)
        .send({ member_id: MEMBER_IDS.SM, hours: 2.5, worked_on: '2026-12-20', note: 'PLC' })
        .expect(201);
      expect(body).toMatchObject({ project_id: p.id, member_id: MEMBER_IDS.SM, hours: 2.5, worked_on: '2026-12-20', note: 'PLC' });
      expect(body.member).toMatchObject({ code: 'SM', full_name: 'Santiago Muñoz' });
    });

    it('sin worked_on usa la fecha de hoy en Bogotá (no la fecha UTC del servidor)', async () => {
      freezeTime('2026-12-01T03:00:00.000Z'); // 22:00 del 30-nov en Bogotá
      const p = seedProject();
      const { body } = await http()
        .post(`/api/projects/${p.id}/time-entries`)
        .set(AUTH)
        .send({ member_id: MEMBER_IDS.SM, hours: 1 })
        .expect(201);
      expect(body.worked_on).toBe('2026-11-30');
    });

    it.each([
      ['hours 0', { member_id: MEMBER_IDS.SM, hours: 0 }],
      ['hours negativas', { member_id: MEMBER_IDS.SM, hours: -2 }],
      ['hours con 3 decimales', { member_id: MEMBER_IDS.SM, hours: 1.255 }],
      ['hours ≥ 10.000', { member_id: MEMBER_IDS.SM, hours: 10000 }],
      ['hours como string', { member_id: MEMBER_IDS.SM, hours: '2' }],
      ['sin hours', { member_id: MEMBER_IDS.SM }],
      ['sin member_id', { hours: 2 }],
      ['member_id no uuid', { member_id: 'SM', hours: 2 }],
      ['worked_on inválido', { member_id: MEMBER_IDS.SM, hours: 2, worked_on: 'ayer' }],
    ])('400: %s', async (_l, body) => {
      const p = seedProject();
      await http().post(`/api/projects/${p.id}/time-entries`).set(AUTH).send(body).expect(400);
      expect(fake.tables.time_entries).toHaveLength(0);
    });

    it('acepta el mínimo 0.01 h', async () => {
      const p = seedProject();
      await http().post(`/api/projects/${p.id}/time-entries`).set(AUTH).send({ member_id: MEMBER_IDS.SM, hours: 0.01 }).expect(201);
    });

    it('400 si el integrante no existe (FK); 404 si el proyecto no existe', async () => {
      const p = seedProject();
      await http().post(`/api/projects/${p.id}/time-entries`).set(AUTH).send({ member_id: UNKNOWN, hours: 1 }).expect(400);
      await http().post(`/api/projects/${UNKNOWN}/time-entries`).set(AUTH).send({ member_id: MEMBER_IDS.SM, hours: 1 }).expect(404);
    });

    it('las horas registradas alimentan el split del detalle; DELETE las quita', async () => {
      const p = seedProject({ amount_cop: 1_000_000, sold_by_id: MEMBER_IDS.JP });
      const e1 = await http().post(`/api/projects/${p.id}/time-entries`).set(AUTH).send({ member_id: MEMBER_IDS.SM, hours: 3 }).expect(201);
      await http().post(`/api/projects/${p.id}/time-entries`).set(AUTH).send({ member_id: MEMBER_IDS.MO, hours: 1 }).expect(201);

      let detail = (await http().get(`/api/projects/${p.id}`).set(AUTH).expect(200)).body;
      const by = (code: string) => detail.split.by_member.find((m: Row) => m.code === code);
      expect(detail.split.total_hours).toBe(4);
      expect(by('SM').execution_cop).toBe(600_000);
      expect(by('MO').execution_cop).toBe(200_000);
      expect(by('JP')).toMatchObject({ hours: 0, execution_cop: 0, commercial_cop: 100_000, total_cop: 100_000 });

      expect((await http().delete(`/api/time-entries/${e1.body.id}`).set(AUTH).expect(200)).body).toEqual({ ok: true, id: e1.body.id });
      await http().delete(`/api/time-entries/${e1.body.id}`).set(AUTH).expect(404);
      detail = (await http().get(`/api/projects/${p.id}`).set(AUTH).expect(200)).body;
      expect(detail.split.total_hours).toBe(1);
      expect(by('MO').execution_cop).toBe(800_000);
    });
  });
});
