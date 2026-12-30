import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Anthropic from '@anthropic-ai/sdk';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.factory';
import { ANTHROPIC_CLIENT } from '../src/ai/ai.constants';
import { AI_ENGINE } from '../src/ai/jobs/ai-engine';
import { CARROCERIAS_HINT } from '../src/prospecting/search/search.constants';
import { SEARCH_SYSTEM_PROMPT } from '../src/prospecting/search/search.prompt';
import { SUPABASE_CLIENT } from '../src/supabase/supabase.constants';
import { FakeSupabase, makeFake, MEMBER_IDS, Row, TOKENS } from './helpers/fake-supabase-accounts';

/** Cliente falso de la Claude API: nunca sale a la red. */
function makeClaude() {
  const create = jest.fn();
  return { create, client: { beta: { messages: { create } } } };
}

const candidate = (over: Record<string, unknown> = {}) => ({
  name: 'Metalmecánica Nueva SAS',
  kind: 'empresa',
  country: 'Colombia',
  city: 'Bogotá',
  region: 'Cundinamarca',
  sector: 'Estructuras metálicas',
  website: 'https://nueva.test',
  source: 'SECOP II',
  source_url: 'https://www.secop.gov.co/proceso/1',
  signal: 'Ganó contrato de puentes',
  recent_award: 'Puentes peatonales IDU',
  offer: 'Planos de taller',
  service_line_id: 1,
  confidence: 'alta',
  conflict_note: null,
  ...over,
});

const searchBlocks = (n: number) =>
  Array.from({ length: n }, (_, i) => [
    { type: 'server_tool_use', id: `srv_${i}`, name: 'web_search', input: { query: `q${i}` } },
    { type: 'web_search_tool_result', tool_use_id: `srv_${i}`, content: [] },
  ]).flat();

const msg = (stop_reason: string, content: unknown[], over: Record<string, unknown> = {}) => ({
  id: 'msg_test',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  stop_reason,
  stop_details: null,
  container: null,
  content,
  usage: { input_tokens: 1, output_tokens: 1 },
  ...over,
});

const reportMsg = (candidates: unknown[], searches = 2) =>
  msg('tool_use', [
    { type: 'thinking', thinking: '', signature: 'x' },
    ...searchBlocks(searches),
    { type: 'tool_use', id: 'toolu_1', name: 'reportar_candidatos', input: { candidates } },
  ]);

const EXISTING = '44444444-4444-4444-8444-000000000001';

function seed(usageToday = 0): Record<string, Row[]> {
  const now = new Date().toISOString();
  return {
    accounts: [
      { id: EXISTING, name: 'Taller Existente Ltda', status: 'frio', website: 'https://existente.test', email: null, platform_url: null },
    ],
    ai_usage: [
      ...Array.from({ length: usageToday }, (_, i) => ({ id: `u${i}`, member_id: MEMBER_IDS.SM, kind: 'busqueda', query: 'x', results: 1, created_at: now })),
      // No cuentan: otro integrante, otro tipo, otro día.
      { id: 'o1', member_id: MEMBER_IDS.JP, kind: 'busqueda', query: 'x', results: 1, created_at: now },
      { id: 'o2', member_id: MEMBER_IDS.SM, kind: 'mensaje', query: null, results: null, created_at: now },
      { id: 'o3', member_id: MEMBER_IDS.SM, kind: 'busqueda', query: 'x', results: 1, created_at: '2020-01-01T12:00:00.000Z' },
    ],
  };
}

describe('Búsqueda de prospectos con IA (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  let claude: ReturnType<typeof makeClaude>;
  const auth = `Bearer ${TOKENS.SM}`;
  const post = (body: object) => request(app.getHttpServer()).post('/api/prospecting/search').set('Authorization', auth).send(body);
  const smUsage = () => fake.table('ai_usage').filter((r) => r.member_id === MEMBER_IDS.SM && r.kind === 'busqueda' && !String(r.id).match(/^(u\d+|o\d)$/));
  const BODY = { query: 'metalmecánicas con contratos de puentes' };

  async function start(client: unknown, usageToday = 0) {
    fake = makeFake(seed(usageToday));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SUPABASE_CLIENT)
      .useValue(fake)
      .overrideProvider(ANTHROPIC_CLIENT)
      .useValue(client)
      .overrideProvider(AI_ENGINE)
      .useValue('api')
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  }

  beforeEach(async () => {
    claude = makeClaude();
    await start(claude.client);
  });
  afterEach(async () => app?.close());

  it('sin token → 401 (POST y GET quota) y no llama al modelo', async () => {
    await request(app.getHttpServer()).post('/api/prospecting/search').send(BODY).expect(401);
    await request(app.getHttpServer()).get('/api/prospecting/search/quota').expect(401);
    expect(claude.create).not.toHaveBeenCalled();
  });

  it('éxito vía tool_use: forma del contrato, llamada al SDK y registro de uso', async () => {
    claude.create.mockResolvedValue(
      reportMsg([
        candidate(),
        candidate({ name: 'Sin enlace', source_url: 'no-url', website: null }),
        candidate({ name: 'METALMECANICA NUEVA S.A.S.', website: null }), // duplicado dentro de la respuesta
        candidate({ name: 'Taller Existente', website: null, source: 'Directorio', source_url: 'https://dir.test/te' }),
        candidate({ name: 'Carrocerías El Sol', website: 'https://sol.test', source_url: 'https://dir.test/sol', service_line_id: 3, confidence: 'media' }),
      ]),
    );
    const res = await post({ ...BODY, region: 'Colombia', kind: 'empresa', service_line_id: 1, max_results: 5 }).expect(200);

    expect(res.body).toMatchObject({ query: BODY.query, model: 'claude-opus-5-5', searches_used: 2, remaining_today: 9 });
    expect(res.body.candidates.map((c: any) => [c.index, c.name])).toEqual([
      [0, 'Metalmecánica Nueva SAS'],
      [1, 'Taller Existente'],
      [2, 'Carrocerías El Sol'],
    ]);
    expect(res.body.candidates[0]).toEqual({
      index: 0,
      name: 'Metalmecánica Nueva SAS',
      kind: 'empresa',
      country: 'Colombia',
      city: 'Bogotá',
      region: 'Cundinamarca',
      sector: 'Estructuras metálicas',
      website: 'https://nueva.test/',
      email: null,
      phone: null,
      contact_url: null,
      source: 'SECOP II',
      source_url: 'https://www.secop.gov.co/proceso/1',
      signal: 'Ganó contrato de puentes',
      recent_award: 'Puentes peatonales IDU',
      offer: 'Planos de taller',
      service_line_id: 1,
      confidence: 'alta',
      duplicate: null,
      conflict_hint: null,
    });
    expect(res.body.candidates[1].duplicate).toEqual({ id: EXISTING, name: 'Taller Existente Ltda', reason: 'nombre' });
    expect(res.body.candidates[2].conflict_hint).toBe(CARROCERIAS_HINT);

    expect(claude.create).toHaveBeenCalledTimes(1);
    const [params, options] = claude.create.mock.calls[0];
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      system: SEARCH_SYSTEM_PROMPT,
      tool_choice: { type: 'auto' },
    });
    for (const k of ['thinking', 'temperature', 'top_p', 'container']) expect(params).not.toHaveProperty(k);
    expect(params.output_config).not.toHaveProperty('format');
    expect(params.tools[0]).toMatchObject({ type: 'web_search_20260318', name: 'web_search', max_uses: 5, user_location: { country: 'CO' } });
    expect(params.tools[0].user_location).not.toHaveProperty('city');
    expect(params.tools[1]).toMatchObject({ name: 'reportar_candidatos', strict: true, input_schema: { additionalProperties: false } });
    expect(params.messages).toHaveLength(1);
    expect(params.messages[0].content).toContain('Consulta: metalmecánicas con contratos de puentes');
    expect(params.messages[0].content).toContain('1. Diseño mecánico y CAD');
    expect(params.messages[0].content).toContain('Máximo de candidatos: 5');
    expect(options.maxRetries).toBe(0);
    expect(options.timeout).toBeGreaterThan(100_000);
    expect(options.timeout).toBeLessThanOrEqual(110_000);

    const rows = smUsage();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ member_id: MEMBER_IDS.SM, kind: 'busqueda', query: BODY.query, results: 3 });
  });

  it('pause_turn: reanuda con el contenido tal cual (sin mensaje extra) y conserva el container', async () => {
    const paused1 = msg('pause_turn', searchBlocks(2), { container: { id: 'cont_1', expires_at: '2027-01-01T00:00:00Z' } });
    const paused2 = msg('pause_turn', searchBlocks(1));
    claude.create
      .mockResolvedValueOnce(paused1)
      .mockResolvedValueOnce(paused2)
      .mockResolvedValueOnce(reportMsg([candidate()], 1));
    const res = await post(BODY).expect(200);
    expect(res.body.searches_used).toBe(4);
    expect(res.body.candidates).toHaveLength(1);

    expect(claude.create).toHaveBeenCalledTimes(3);
    const second = claude.create.mock.calls[1][0];
    const third = claude.create.mock.calls[2][0];
    expect(second.messages).toHaveLength(2);
    expect(second.messages[1]).toEqual({ role: 'assistant', content: paused1.content });
    expect(second.container).toBe('cont_1');
    expect(third.messages).toHaveLength(3);
    expect(third.messages[2]).toEqual({ role: 'assistant', content: paused2.content });
    expect(third.messages.filter((m: any) => m.role === 'user')).toHaveLength(1);
    expect(third.container).toBe('cont_1'); // se conserva aunque la respuesta siguiente no traiga container
    expect(third.system).toBe(SEARCH_SYSTEM_PROMPT);
  });

  it('pause_turn más de 3 veces → 502 y cuenta para el límite', async () => {
    claude.create.mockResolvedValue(msg('pause_turn', searchBlocks(1)));
    const res = await post(BODY).expect(502);
    expect(res.body.message).toBe('No se pudo completar la búsqueda; intenta de nuevo');
    expect(claude.create).toHaveBeenCalledTimes(4); // 1 + 3 reanudaciones
    expect(smUsage()).toEqual([expect.objectContaining({ results: 0 })]);
  });

  it('end_turn sin llamar a reportar_candidatos → 502 y registra uso con 0 resultados', async () => {
    claude.create.mockResolvedValue(msg('end_turn', [...searchBlocks(1), { type: 'text', text: 'Aquí tienes la lista: ...' }]));
    await post(BODY).expect(502);
    expect(smUsage()).toEqual([expect.objectContaining({ query: BODY.query, results: 0 })]);
  });

  it('refusal → 502 y registra uso', async () => {
    claude.create.mockResolvedValue(msg('refusal', [], { stop_details: { type: 'refusal', category: null, explanation: null } }));
    const res = await post(BODY).expect(502);
    expect(res.body.message).toBe('No se pudo completar la búsqueda; intenta de nuevo');
    expect(smUsage()).toHaveLength(1);
  });

  it('max_tokens → 502', async () => {
    claude.create.mockResolvedValue(msg('max_tokens', searchBlocks(1)));
    await post(BODY).expect(502);
  });

  it('entrada de reportar_candidatos sin lista → 502', async () => {
    claude.create.mockResolvedValue(msg('tool_use', [{ type: 'tool_use', id: 't', name: 'reportar_candidatos', input: { otra: 1 } }]));
    await post(BODY).expect(502);
    expect(smUsage()).toHaveLength(1);
  });

  it('error HTTP de la API en la primera petición → 502/503 sin cobrar la búsqueda', async () => {
    claude.create.mockRejectedValueOnce(new Anthropic.InternalServerError(500, { type: 'error' }, 'boom', new Headers()));
    await post(BODY).expect(502);
    claude.create.mockRejectedValueOnce(new Anthropic.RateLimitError(429, { type: 'error' }, 'rl', new Headers()));
    const res = await post(BODY).expect(503);
    expect(res.body.message).toBe('El generador está ocupado, intenta en un minuto');
    expect(smUsage()).toHaveLength(0);
  });

  it('timeout de la petición → 502 y sí cobra (pudo haber buscado)', async () => {
    claude.create.mockRejectedValueOnce(new Anthropic.APIConnectionTimeoutError());
    await post(BODY).expect(502);
    expect(smUsage()).toHaveLength(1);
  });

  it('límite diario: con 10 búsquedas hoy → 429 sin llamar al modelo; quota refleja el uso', async () => {
    await app.close();
    claude = makeClaude();
    await start(claude.client, 10);
    const res = await post(BODY).expect(429);
    expect(res.body.message).toBe('Llegaste al límite de 10 búsquedas por hoy');
    expect(claude.create).not.toHaveBeenCalled();
    expect(fake.calls('ai_usage', 'insert')).toHaveLength(0);

    const q = await request(app.getHttpServer()).get('/api/prospecting/search/quota').set('Authorization', auth).expect(200);
    expect(q.body).toEqual({ limit: 10, used: 10, remaining_today: 0 });
  });

  it('con 9 búsquedas hoy, la décima pasa y deja remaining_today 0', async () => {
    await app.close();
    claude = makeClaude();
    await start(claude.client, 9);
    claude.create.mockResolvedValue(reportMsg([candidate()]));
    const res = await post(BODY).expect(200);
    expect(res.body.remaining_today).toBe(0);
    await post(BODY).expect(429);
    expect(claude.create).toHaveBeenCalledTimes(1);
  });

  it('GET quota sin uso → { limit: 10, used: 0, remaining_today: 10 } (ignora otros integrantes, tipos y días)', async () => {
    const q = await request(app.getHttpServer()).get('/api/prospecting/search/quota').set('Authorization', auth).expect(200);
    expect(q.body).toEqual({ limit: 10, used: 0, remaining_today: 10 });
  });

  it('sin ANTHROPIC_API_KEY → 503 sin registrar uso', async () => {
    await app.close();
    await start(null);
    const res = await post(BODY).expect(503);
    expect(res.body.message).toBe('El generador con IA no está configurado');
    expect(fake.calls('ai_usage')).toHaveLength(0);
  });

  it.each([
    [{}],
    [{ query: 'corta' }],
    [{ query: '          corta       ' }], // se recorta antes de validar
    [{ query: 'x'.repeat(301) }],
    [{ ...BODY, region: 'Asia' }],
    [{ ...BODY, kind: 'persona' }],
    [{ ...BODY, service_line_id: 7 }],
    [{ ...BODY, service_line_id: 0 }],
    [{ ...BODY, max_results: 4 }],
    [{ ...BODY, max_results: 16 }],
    [{ ...BODY, max_results: 7.5 }],
  ])('validación → 400 (%j)', async (body) => {
    await post(body).expect(400);
    expect(claude.create).not.toHaveBeenCalled();
  });

  it('max_results por defecto 10 y región distinta de Colombia sin ubicación', async () => {
    const many = Array.from({ length: 14 }, (_, i) => candidate({ name: `Empresa ${i}`, website: `https://e${i}.test`, source_url: `https://dir.test/${i}` }));
    claude.create.mockResolvedValue(reportMsg(many));
    const res = await post({ ...BODY, region: 'Europa' }).expect(200);
    expect(res.body.candidates).toHaveLength(10);
    const params = claude.create.mock.calls[0][0];
    expect(params.tools[0]).not.toHaveProperty('user_location');
    expect(params.messages[0].content).toContain('Máximo de candidatos: 10');
  });
});
