import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.factory';
import { ANTHROPIC_CLIENT } from '../src/ai/ai.constants';
import { AI_ENGINE } from '../src/ai/jobs/ai-engine';
import { bogotaDate } from '../src/common/calc';
import { NotificationsService } from '../src/notifications/notifications.service';
import { namesSummary } from '../src/notifications/notifications.texts';
import { SUPABASE_CLIENT } from '../src/supabase/supabase.constants';
import { FakeSupabase, makeFake, MEMBER_IDS, Row, TOKENS } from './helpers/fake-supabase-accounts';

const ACC = '66666666-6666-4666-8666-000000000001';
const ACC_JP = '66666666-6666-4666-8666-000000000002';
const PROJ = '77777777-7777-4777-8777-000000000001';
const PROJ2 = '77777777-7777-4777-8777-000000000002';
const N = (n: number) => `88888888-8888-4888-8888-${String(n).padStart(12, '0')}`;
const J = (n: number) => `99999999-9999-4999-8999-${String(n).padStart(12, '0')}`;

const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const ahead = (ms: number) => new Date(Date.now() + ms).toISOString();

function seed(): Record<string, Row[]> {
  return {
    service_lines: [{ id: 1, name: 'Diseño mecánico y CAD', color: '#2A7F86' }],
    accounts: [
      { id: ACC, name: 'Metalmecánica Andina SAS', status: 'frio', owner_id: null, website: null, email: null, platform_url: null },
      { id: ACC_JP, name: 'Flotas del Norte', status: 'frio', owner_id: MEMBER_IDS.JP, website: null, email: null, platform_url: null },
    ],
    contacts: [],
    activities: [],
    import_batches: [],
    notifications: [],
    ai_jobs: [],
    ai_workers: [],
    ai_usage: [],
    project_tasks: [],
    projects: [],
  };
}

describe('Notificaciones (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  const SM = `Bearer ${TOKENS.SM}`;
  const JP = `Bearer ${TOKENS.JP_UNLINKED}`; // se vincula por correo al integrante JP en el primer acceso
  const server = () => app.getHttpServer();
  const list = (auth = SM, query = '') => request(server()).get(`/api/notifications${query}`).set('Authorization', auth);
  const notes = (member: string) => fake.table('notifications').filter((n) => n.member_id === member);

  beforeEach(async () => {
    fake = makeFake(seed());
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

  const seedNote = (over: Row) => ({
    kind: 'asignado', title: 'x', body: null, link: null, account_id: null, read_at: null, dedupe_key: null, ...over,
  });

  describe('rutas', () => {
    it('sin token → 401', async () => {
      await request(server()).get('/api/notifications').expect(401);
      await request(server()).post('/api/notifications/read-all').expect(401);
    });

    it('vacío: { items: [], unread: 0 }', async () => {
      const res = await list().expect(200);
      expect(res.body).toEqual({ items: [], unread: 0 });
    });

    it('solo las propias, más nuevas primero, con unread, filtro unread=true y limit', async () => {
      fake.table('notifications').push(
        seedNote({ id: N(1), member_id: MEMBER_IDS.SM, title: 'vieja', created_at: ago(3 * 60_000), read_at: ago(60_000) }),
        seedNote({ id: N(2), member_id: MEMBER_IDS.SM, title: 'nueva', created_at: ago(60_000) }),
        seedNote({ id: N(3), member_id: MEMBER_IDS.SM, title: 'media', created_at: ago(2 * 60_000) }),
        seedNote({ id: N(4), member_id: MEMBER_IDS.JP, title: 'de JP', created_at: ago(1000) }),
      );
      const all = await list().expect(200);
      expect(all.body.items.map((n: Row) => n.title)).toEqual(['nueva', 'media', 'vieja']);
      expect(all.body.unread).toBe(2);
      expect(all.body.items[0]).toEqual({
        id: N(2), member_id: MEMBER_IDS.SM, kind: 'asignado', title: 'nueva', body: null, link: null, account_id: null,
        read_at: null, created_at: expect.any(String),
      });
      expect(all.body.items[0]).not.toHaveProperty('dedupe_key');

      const unread = await list(SM, '?unread=true').expect(200);
      expect(unread.body.items.map((n: Row) => n.id)).toEqual([N(2), N(3)]);
      const limited = await list(SM, '?limit=1').expect(200);
      expect(limited.body.items).toHaveLength(1);
      expect(limited.body.unread).toBe(2);
      await list(SM, '?limit=0').expect(400);
      await list(SM, '?limit=101').expect(400);
    });

    it('POST :id/read marca la propia (idempotente); la de otro o inexistente → 404; id inválido → 400', async () => {
      fake.table('notifications').push(
        seedNote({ id: N(1), member_id: MEMBER_IDS.SM, created_at: ago(1000) }),
        seedNote({ id: N(2), member_id: MEMBER_IDS.JP, created_at: ago(1000) }),
      );
      const res = await request(server()).post(`/api/notifications/${N(1)}/read`).set('Authorization', SM).expect(200);
      expect(res.body).toMatchObject({ id: N(1), read_at: expect.any(String) });
      const first = fake.table('notifications').find((n) => n.id === N(1))!.read_at;
      expect(first).toBeTruthy();
      await request(server()).post(`/api/notifications/${N(1)}/read`).set('Authorization', SM).expect(200);
      expect(fake.table('notifications').find((n) => n.id === N(1))!.read_at).toBe(first);

      await request(server()).post(`/api/notifications/${N(2)}/read`).set('Authorization', SM).expect(404);
      expect(fake.table('notifications').find((n) => n.id === N(2))!.read_at).toBeNull();
      await request(server()).post(`/api/notifications/${N(9)}/read`).set('Authorization', SM).expect(404);
      await request(server()).post('/api/notifications/no-es-uuid/read').set('Authorization', SM).expect(400);
    });

    it('POST read-all solo toca las propias sin leer', async () => {
      fake.table('notifications').push(
        seedNote({ id: N(1), member_id: MEMBER_IDS.SM, created_at: ago(1000) }),
        seedNote({ id: N(2), member_id: MEMBER_IDS.SM, created_at: ago(1000) }),
        seedNote({ id: N(3), member_id: MEMBER_IDS.SM, created_at: ago(1000), read_at: ago(500) }),
        seedNote({ id: N(4), member_id: MEMBER_IDS.JP, created_at: ago(1000) }),
      );
      const res = await request(server()).post('/api/notifications/read-all').set('Authorization', SM).expect(200);
      expect(res.body).toEqual({ updated: 2, unread: 0 });
      expect(notes(MEMBER_IDS.SM).every((n) => n.read_at)).toBe(true);
      expect(notes(MEMBER_IDS.JP)[0].read_at).toBeNull();
      expect((await list().expect(200)).body.unread).toBe(0);
    });
  });

  describe('NotificationsService.notify', () => {
    const svc = () => app.get(NotificationsService);

    it('con la misma dedupe_key no repite; claves iguales de otro integrante sí cuentan aparte', async () => {
      const a = await svc().notify(MEMBER_IDS.SM, { kind: 'seguimiento', title: 'Hoy', dedupe_key: 'k1' });
      const b = await svc().notify(MEMBER_IDS.SM, { kind: 'seguimiento', title: 'Hoy otra vez', dedupe_key: 'k1' });
      const c = await svc().notify(MEMBER_IDS.JP, { kind: 'seguimiento', title: 'Hoy', dedupe_key: 'k1' });
      expect(a).toMatchObject({ member_id: MEMBER_IDS.SM, kind: 'seguimiento', title: 'Hoy', read_at: null });
      expect(b).toBeNull();
      expect(c).not.toBeNull();
      expect(notes(MEMBER_IDS.SM)).toHaveLength(1);
      expect(notes(MEMBER_IDS.SM)[0].dedupe_key).toBe('k1');
    });

    it('carrera con el índice único (23505) → null sin lanzar', async () => {
      fake.fail({ table: 'notifications', op: 'insert', error: { code: '23505', message: 'duplicate key value' } });
      await expect(svc().notify(MEMBER_IDS.SM, { kind: 'tarea', title: 't', dedupe_key: 'k' })).resolves.toBeNull();
    });

    it('nunca lanza: error de BD, sin integrante o tipo desconocido → null', async () => {
      fake.fail({ table: 'notifications', op: 'insert', error: { code: 'XX000', message: 'boom' } });
      await expect(svc().notify(MEMBER_IDS.SM, { kind: 'tarea', title: 't' })).resolves.toBeNull();
      fake.fail({ table: 'notifications', op: 'select', error: { code: 'XX000', message: 'boom' } });
      await expect(svc().notify(MEMBER_IDS.SM, { kind: 'tarea', title: 't', dedupe_key: 'z' })).resolves.toBeNull();
      await expect(svc().notify(null, { kind: 'tarea', title: 't' })).resolves.toBeNull();
      await expect(svc().notify(MEMBER_IDS.SM, { kind: 'otro' as never, title: 't' })).resolves.toBeNull();
      expect(fake.table('notifications')).toHaveLength(0);
    });

    it('namesSummary', () => {
      expect(namesSummary([])).toBe('');
      expect(namesSummary(['A'])).toBe('A');
      expect(namesSummary(['A', 'B'])).toBe('A y B');
      expect(namesSummary(['A', 'B', 'C'])).toBe('A, B y C');
      expect(namesSummary(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C y 2 más');
    });
  });

  describe('asignado', () => {
    it('POST /api/accounts con responsable distinto de quien crea → aviso al responsable', async () => {
      const res = await request(server())
        .post('/api/accounts')
        .set('Authorization', SM)
        .send({ name: 'Taller Nuevo', owner_id: MEMBER_IDS.MO })
        .expect(201);
      expect(notes(MEMBER_IDS.MO)).toEqual([
        expect.objectContaining({
          kind: 'asignado',
          title: 'Te asignaron un prospecto: Taller Nuevo',
          body: 'Te lo asignó Santiago Muñoz.',
          link: `/prospectos/${res.body.id}`,
          account_id: res.body.id,
        }),
      ]);
      expect(notes(MEMBER_IDS.SM)).toHaveLength(0);
    });

    it('sin responsable o asignándose a sí mismo → sin aviso; un fallo al avisar no rompe la creación', async () => {
      await request(server()).post('/api/accounts').set('Authorization', SM).send({ name: 'Sin dueño' }).expect(201);
      await request(server()).post('/api/accounts').set('Authorization', SM).send({ name: 'Mío', owner_id: MEMBER_IDS.SM }).expect(201);
      expect(fake.table('notifications')).toHaveLength(0);
      fake.fail({ table: 'notifications', op: 'insert', error: { code: 'XX000', message: 'boom' } });
      await request(server()).post('/api/accounts').set('Authorization', SM).send({ name: 'Para SO', owner_id: MEMBER_IDS.SO }).expect(201);
      expect(fake.table('accounts').some((a) => a.name === 'Para SO')).toBe(true);
    });

    it('PATCH: avisa solo si el responsable cambia y no es quien edita', async () => {
      const patch = (id: string, body: Row) => request(server()).patch(`/api/accounts/${id}`).set('Authorization', SM).send(body);
      await patch(ACC, { owner_id: MEMBER_IDS.SO }).expect(200);
      expect(notes(MEMBER_IDS.SO)).toEqual([
        expect.objectContaining({ kind: 'asignado', title: 'Te asignaron un prospecto: Metalmecánica Andina SAS', link: `/prospectos/${ACC}` }),
      ]);
      await patch(ACC, { owner_id: MEMBER_IDS.SO, city: 'Bogotá' }).expect(200); // mismo responsable
      await patch(ACC, { city: 'Medellín' }).expect(200);
      expect(notes(MEMBER_IDS.SO)).toHaveLength(1);
      await patch(ACC, { owner_id: MEMBER_IDS.SM }).expect(200); // se lo asigna a sí mismo
      expect(notes(MEMBER_IDS.SM)).toHaveLength(0);
      await patch(ACC, { owner_id: null }).expect(200);
      expect(fake.table('notifications')).toHaveLength(1);
    });

    it('importación: un aviso por responsable con el conteo del lote; nada para quien importa ni en dry_run', async () => {
      const rows = [
        { name: 'Uno', owner_id: MEMBER_IDS.JP },
        { name: 'Dos', owner_id: MEMBER_IDS.JP },
        { name: 'Tres', owner_id: MEMBER_IDS.JP },
        { name: 'Cuatro', owner_id: MEMBER_IDS.SO },
        { name: 'Cinco', owner_id: MEMBER_IDS.SM },
        { name: 'Seis' },
      ];
      const post = (dry_run: boolean) =>
        request(server()).post('/api/prospecting/import').set('Authorization', SM).send({ source: 'SECOP II', dry_run, rows });
      await post(true).expect(200);
      expect(fake.table('notifications')).toHaveLength(0);

      const res = await post(false).expect(200);
      const batchId = res.body.batch_id;
      expect(notes(MEMBER_IDS.JP)).toEqual([
        expect.objectContaining({
          kind: 'asignado',
          title: 'Te asignaron 3 prospectos (importación)',
          body: 'Uno, Dos y Tres. Importó Santiago Muñoz.',
          link: `/prospectos?owner=${MEMBER_IDS.JP}`,
          account_id: null,
          dedupe_key: `import:${batchId}`,
        }),
      ]);
      const cuatro = fake.table('accounts').find((a) => a.name === 'Cuatro')!;
      expect(notes(MEMBER_IDS.SO)).toEqual([
        expect.objectContaining({
          title: 'Te asignaron un prospecto (importación): Cuatro',
          link: `/prospectos/${cuatro.id}`,
          account_id: cuatro.id,
        }),
      ]);
      expect(notes(MEMBER_IDS.SM)).toHaveLength(0);
    });
  });

  describe('ia_listo / ia_error', () => {
    const job = (over: Row): Row => ({
      kind: 'mensaje', status: 'listo', member_id: MEMBER_IDS.SM,
      input: { system: 's', user: 'u', meta: { account_id: ACC, channel: 'whatsapp', language: 'es', step: 'primer_contacto' } },
      result: { subject: null, body: 'Hola', missing: [] }, error: null, worker_id: null,
      created_at: ago(60_000), started_at: ago(50_000), finished_at: ago(10_000), ...over,
    });
    const getJob = (id: string, auth = SM) => request(server()).get(`/api/ai/jobs/${id}`).set('Authorization', auth);

    it('GET del trabajo listo (mensaje) crea ia_listo una sola vez, con el nombre de la cuenta y enlace a ella', async () => {
      fake.table('ai_jobs').push(job({ id: J(1) }));
      await getJob(J(1)).expect(200);
      await getJob(J(1)).expect(200);
      expect(notes(MEMBER_IDS.SM)).toEqual([
        expect.objectContaining({
          kind: 'ia_listo',
          title: 'El borrador de mensaje para Metalmecánica Andina SAS está listo',
          link: `/prospectos/${ACC}`,
          account_id: ACC,
          dedupe_key: `job:${J(1)}`,
        }),
      ]);
    });

    it('pendiente o en proceso no avisa; error de búsqueda → ia_error con el texto del worker', async () => {
      fake.table('ai_jobs').push(
        job({ id: J(1), status: 'pendiente', result: null, created_at: ago(1000), started_at: null, finished_at: null }),
        job({ id: J(2), kind: 'busqueda', status: 'error', result: null, error: 'El CLI falló', input: { system: 's', user: 'u', meta: { query: 'talleres en Bogotá' } } }),
      );
      await getJob(J(1)).expect(200);
      expect(fake.table('notifications')).toHaveLength(0);
      await getJob(J(2)).expect(200);
      expect(notes(MEMBER_IDS.SM)).toEqual([
        expect.objectContaining({ kind: 'ia_error', title: 'La búsqueda con IA falló', body: 'El CLI falló', link: '/prospeccion?tab=buscar' }),
      ]);
    });

    it('vencido al leer y listo ilegible → ia_error; búsqueda lista → ia_listo con la consulta', async () => {
      fake.table('ai_jobs').push(
        job({ id: J(1), status: 'pendiente', result: null, created_at: ago(4 * 60_000), started_at: null, finished_at: null }),
        job({ id: J(2), result: { nada: true } }),
        job({ id: J(3), kind: 'busqueda', result: { candidates: [] }, input: { system: 's', user: 'u', meta: { query: 'metalmecánicas', max_results: 10 } } }),
      );
      expect((await getJob(J(1)).expect(200)).body.status).toBe('vencido');
      expect((await getJob(J(2)).expect(200)).body.status).toBe('error');
      expect((await getJob(J(3)).expect(200)).body.status).toBe('listo');
      const byKey = (k: string) => fake.table('notifications').find((n) => n.dedupe_key === k);
      expect(byKey(`job:${J(1)}`)).toMatchObject({ kind: 'ia_error', body: 'El motor de IA no respondió. Revisa que el worker esté encendido.' });
      expect(byKey(`job:${J(2)}`)).toMatchObject({ kind: 'ia_error', title: 'El mensaje con IA para Metalmecánica Andina SAS falló' });
      expect(byKey(`job:${J(3)}`)).toMatchObject({ kind: 'ia_listo', body: '«metalmecánicas». Revisa los candidatos.', link: '/prospeccion?tab=buscar' });
    });

    it('barrido en GET /api/notifications: terminados de las últimas 24 h, solo los propios, sin repetir', async () => {
      fake.table('ai_jobs').push(
        job({ id: J(1) }),
        job({ id: J(2), status: 'listo', result: 'texto sin JSON' }),
        job({ id: J(3), created_at: ago(2 * DAY) }),
        job({ id: J(4), member_id: MEMBER_IDS.JP }),
        job({ id: J(5), status: 'en_proceso', result: null, finished_at: null }),
      );
      const res = await list().expect(200);
      expect(res.body.unread).toBe(2);
      const kinds = Object.fromEntries(notes(MEMBER_IDS.SM).map((n) => [n.dedupe_key, n.kind]));
      expect(kinds).toEqual({ [`job:${J(1)}`]: 'ia_listo', [`job:${J(2)}`]: 'ia_error' });
      await list().expect(200);
      await getJob(J(1)).expect(200); // el GET del trabajo no duplica lo que creó el barrido
      expect(notes(MEMBER_IDS.SM)).toHaveLength(2);
      expect(notes(MEMBER_IDS.JP)).toHaveLength(0);
    });

    it('un barrido que falla no rompe el GET', async () => {
      fake.fail({ table: 'ai_jobs', op: 'select', error: { code: 'XX000', message: 'boom' } });
      fake.fail({ table: 'accounts', op: 'select', error: { code: 'XX000', message: 'boom' } });
      fake.fail({ table: 'project_tasks', op: 'select', error: { code: 'XX000', message: 'boom' } });
      await list().expect(200);
    });
  });

  describe('seguimiento (resumen diario)', () => {
    it('una notificación por día con los seguimientos de hoy o atrasados de sus cuentas', async () => {
      fake.table('accounts').push(
        { id: 'a1', name: 'Atrasada', status: 'contactado', owner_id: MEMBER_IDS.SM, next_followup_at: ago(DAY) },
        { id: 'a2', name: 'De hoy', status: 'seguimiento_1', owner_id: MEMBER_IDS.SM, next_followup_at: ago(1000) },
        { id: 'a3', name: 'Mañana', status: 'contactado', owner_id: MEMBER_IDS.SM, next_followup_at: ahead(2 * DAY) },
        { id: 'a4', name: 'Ganada', status: 'ganado', owner_id: MEMBER_IDS.SM, next_followup_at: ago(DAY) },
        { id: 'a5', name: 'De JP', status: 'contactado', owner_id: MEMBER_IDS.JP, next_followup_at: ago(DAY) },
      );
      await list().expect(200);
      await list().expect(200);
      expect(notes(MEMBER_IDS.SM)).toEqual([
        expect.objectContaining({
          kind: 'seguimiento',
          title: 'Tienes 2 seguimientos para hoy',
          body: 'Atrasada y De hoy.',
          link: `/prospectos?due=1&owner=${MEMBER_IDS.SM}`,
          dedupe_key: `seguimiento:${bogotaDate(new Date())}`,
        }),
      ]);
    });

    it('uno solo: singular y enlace directo a la cuenta; ninguno → sin notificación', async () => {
      await list().expect(200);
      expect(fake.table('notifications')).toHaveLength(0);
      fake.table('accounts').push({ id: 'a1', name: 'Única', status: 'respondio', owner_id: MEMBER_IDS.SM, next_followup_at: ago(1000) });
      await list().expect(200);
      expect(notes(MEMBER_IDS.SM)).toEqual([
        expect.objectContaining({ title: 'Tienes 1 seguimiento para hoy', link: '/prospectos/a1', account_id: 'a1' }),
      ]);
    });
  });

  describe('tarea (resumen diario)', () => {
    it('tareas asignadas sin terminar para hoy o vencidas, una vez por día', async () => {
      const today = bogotaDate(new Date());
      const yesterday = bogotaDate(new Date(Date.now() - DAY));
      const tomorrow = bogotaDate(new Date(Date.now() + DAY));
      fake.table('project_tasks').push(
        { id: 't1', project_id: PROJ, title: 'Planos', status: 'pendiente', assignee_id: MEMBER_IDS.SM, due_date: yesterday },
        { id: 't2', project_id: PROJ, title: 'Memoria', status: 'en_progreso', assignee_id: MEMBER_IDS.SM, due_date: today },
        { id: 't3', project_id: PROJ, title: 'Futuro', status: 'pendiente', assignee_id: MEMBER_IDS.SM, due_date: tomorrow },
        { id: 't4', project_id: PROJ, title: 'Hecha', status: 'hecho', assignee_id: MEMBER_IDS.SM, due_date: yesterday },
        { id: 't5', project_id: PROJ, title: 'Sin fecha', status: 'pendiente', assignee_id: MEMBER_IDS.SM, due_date: null },
        { id: 't6', project_id: PROJ, title: 'De JP', status: 'pendiente', assignee_id: MEMBER_IDS.JP, due_date: today },
      );
      await list().expect(200);
      await list().expect(200);
      expect(notes(MEMBER_IDS.SM)).toEqual([
        expect.objectContaining({
          kind: 'tarea',
          title: 'Tienes 2 tareas para hoy o vencidas',
          body: 'Planos y Memoria. Vencidas: 1.',
          link: `/proyectos/${PROJ}`,
          dedupe_key: `tarea:${today}`,
        }),
      ]);
    });

    it('de varios proyectos → enlace a /proyectos', async () => {
      const today = bogotaDate(new Date());
      fake.table('project_tasks').push(
        { id: 't1', project_id: PROJ, title: 'A', status: 'pendiente', assignee_id: MEMBER_IDS.SM, due_date: today },
        { id: 't2', project_id: PROJ2, title: 'B', status: 'pendiente', assignee_id: MEMBER_IDS.SM, due_date: today },
      );
      await list().expect(200);
      expect(notes(MEMBER_IDS.SM)[0]).toMatchObject({ link: '/proyectos', body: 'A y B.' });
    });
  });

  it('JP (vinculado por correo) solo ve lo suyo', async () => {
    fake.table('notifications').push(seedNote({ id: N(1), member_id: MEMBER_IDS.SM, created_at: ago(1000) }));
    const res = await list(JP).expect(200);
    expect(res.body).toEqual({ items: [], unread: 0 });
  });
});
