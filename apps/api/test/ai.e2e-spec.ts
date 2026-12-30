import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Anthropic from '@anthropic-ai/sdk';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.factory';
import { ANTHROPIC_CLIENT } from '../src/ai/ai.constants';
import { AI_ENGINE } from '../src/ai/jobs/ai-engine';
import { SYSTEM_PROMPT } from '../src/ai/prompt';
import { SUPABASE_CLIENT } from '../src/supabase/supabase.constants';
import { FakeSupabase, makeFake, MEMBER_IDS, Row, TOKENS } from './helpers/fake-supabase-accounts';

const ACC = '44444444-4444-4444-8444-000000000001';
const ACC_DE = '44444444-4444-4444-8444-000000000002';
const TPL = '33333333-3333-4333-8333-000000000001';
const MISSING = '99999999-9999-4999-8999-999999999999';

/** Cliente falso de la Claude API: nunca sale a la red. */
function makeClaude() {
  const create = jest.fn();
  return { create, client: { beta: { messages: { create } } } };
}

const reply = (obj: unknown, over: Partial<Record<string, unknown>> = {}) => ({
  id: 'msg_test',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  stop_reason: 'end_turn',
  content: [
    { type: 'thinking', thinking: '', signature: 'x' },
    { type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) },
  ],
  usage: { input_tokens: 1, output_tokens: 1 },
  ...over,
});

function seed(): Record<string, Row[]> {
  return {
    service_lines: [{ id: 1, name: 'Diseño mecánico y CAD', color: '#2A7F86' }],
    accounts: [
      {
        id: ACC, name: 'Metalmecánica Andina SAS', kind: 'empresa', status: 'frio', country: 'Colombia', city: 'Bogotá',
        sector: 'Estructuras metálicas', recent_award: 'Puentes peatonales SECOP II', offer: 'Planos de taller',
        email: 'ventas@andina.test', phone: '+57 3001234567', notes: 'NOTA INTERNA secreta',
        channel: 'whatsapp', language: 'es', service_line_id: 1, owner_id: MEMBER_IDS.SM,
      },
      { id: ACC_DE, name: 'Stahlbau GmbH', kind: 'empresa', status: 'frio', country: 'Alemania', channel: null, language: 'de' },
    ],
    contacts: [
      { id: 'c1', account_id: ACC, full_name: 'Pedro Gómez', position: 'Compras', email: 'pedro@andina.test', is_decision_maker: false, created_at: '2026-01-01' },
      { id: 'c2', account_id: ACC, full_name: 'Laura Pérez', position: 'Gerente', phone: '3119998888', is_decision_maker: true, created_at: '2026-01-02' },
    ],
    activities: [
      { id: 'a1', account_id: ACC, type: 'nota', summary: 'Actividad vieja', occurred_at: '2026-10-01T00:00:00Z' },
      { id: 'a2', account_id: ACC, type: 'nota', summary: 'Actividad 2', occurred_at: '2026-11-01T00:00:00Z' },
      { id: 'a3', account_id: ACC, type: 'llamada', summary: 'Actividad 3', occurred_at: '2026-12-01T00:00:00Z' },
      { id: 'a4', account_id: ACC, type: 'nota', summary: 'Actividad reciente', occurred_at: '2026-12-20T00:00:00Z' },
    ],
    message_templates: [{ id: TPL, name: 'Taller', language: 'es', audience: 'taller', body: 'Hola, [nombre]. Vi que ganaron [proyecto].' }],
  };
}

describe('Generador de mensajes IA (e2e)', () => {
  let app: INestApplication;
  let fake: FakeSupabase;
  let claude: ReturnType<typeof makeClaude>;
  const auth = `Bearer ${TOKENS.SM}`;
  const post = (body: object) => request(app.getHttpServer()).post('/api/ai/message').set('Authorization', auth).send(body);

  async function start(client: unknown) {
    fake = makeFake(seed());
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

  it('sin token → 401 y no llama al modelo', async () => {
    await request(app.getHttpServer()).post('/api/ai/message').send({ account_id: ACC, step: 'primer_contacto' }).expect(401);
    expect(claude.create).not.toHaveBeenCalled();
  });

  it('éxito: forma del contrato, defaults de la cuenta y llamada al SDK', async () => {
    claude.create.mockResolvedValue(
      reply({ subject: 'No debería salir', body: 'Hola, Laura. Soy Santiago [apellido]...', missing: ['[apellido]'] }),
    );
    const res = await post({ account_id: ACC, step: 'primer_contacto', template_id: TPL, instructions: 'Tono cercano' }).expect(200);
    expect(res.body).toEqual({
      subject: null, // canal whatsapp (de la cuenta) → sin asunto
      body: 'Hola, Laura. Soy Santiago [apellido]...',
      language: 'es',
      channel: 'whatsapp',
      step: 'primer_contacto',
      missing: ['[apellido]'],
      model: 'claude-opus-5-5',
    });

    expect(claude.create).toHaveBeenCalledTimes(1);
    const params = claude.create.mock.calls[0][0];
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema' } },
      system: SYSTEM_PROMPT,
    });
    expect(params.output_config.format.schema.required).toEqual(['subject', 'body', 'missing']);
    expect(params).not.toHaveProperty('thinking');
    expect(params).not.toHaveProperty('temperature');
    expect(params).not.toHaveProperty('top_p');
    expect(params.messages).toHaveLength(1);
    expect(params.messages[0].role).toBe('user');

    const user: string = params.messages[0].content;
    expect(user).toContain('Laura Pérez'); // decisor, no el primero
    expect(user).toContain('Gerente');
    expect(user).toContain('Diseño mecánico y CAD');
    expect(user).toContain('Puentes peatonales SECOP II');
    expect(user).toContain('Santiago Muñoz, Automatización y software');
    expect(user).toContain('Tono cercano');
    expect(user).toContain('Vi que ganaron [proyecto]');
    expect(user).toContain('Teléfono, WhatsApp o correo de la empresa');
    expect(user).toContain('Actividad reciente');
    expect(user).not.toContain('Actividad vieja'); // solo las 3 últimas
    for (const secret of ['ventas@andina.test', '3001234567', 'NOTA INTERNA', 'pedro@andina.test', '3119998888']) {
      expect(user).not.toContain(secret);
    }
  });

  it('correo → asunto; defaults canal correo e idioma de la cuenta (de); marcadores del texto en missing', async () => {
    claude.create.mockResolvedValue(reply({ subject: 'Konstruktionszeichnungen', body: 'Guten Tag [Name], ... [dirección postal]', missing: [] }));
    const res = await post({ account_id: ACC_DE, step: 'seguimiento_1' }).expect(200);
    expect(res.body).toMatchObject({ subject: 'Konstruktionszeichnungen', channel: 'correo', language: 'de', step: 'seguimiento_1' });
    expect(res.body.missing).toEqual(['[Name]', '[dirección postal]']);
    const user: string = claude.create.mock.calls[0][0].messages[0].content;
    expect(user).toContain('Idioma del mensaje: alemán');
    expect(user).toContain('Formulario o carta');
    expect(user).toContain('usa [nombre]'); // sin contacto
  });

  it('channel y language explícitos ganan sobre los de la cuenta', async () => {
    claude.create.mockResolvedValue(reply({ subject: 'Drawings', body: 'Hi', missing: [] }));
    const res = await post({ account_id: ACC, step: 'seguimiento_2', channel: 'correo', language: 'en' }).expect(200);
    expect(res.body).toMatchObject({ subject: 'Drawings', channel: 'correo', language: 'en' });
  });

  it('el modelo devuelto viene de la respuesta (fallback del servidor)', async () => {
    claude.create.mockResolvedValue(reply({ subject: null, body: 'Hola', missing: [] }, { model: 'claude-opus-4-8' }));
    const res = await post({ account_id: ACC, step: 'primer_contacto' }).expect(200);
    expect(res.body.model).toBe('claude-opus-4-8');
  });

  it('404 cuenta y plantilla, sin llamar al modelo', async () => {
    const a = await post({ account_id: MISSING, step: 'primer_contacto' }).expect(404);
    expect(a.body.message).toBe('Cuenta no encontrada');
    const t = await post({ account_id: ACC, step: 'primer_contacto', template_id: MISSING }).expect(404);
    expect(t.body.message).toBe('Plantilla no encontrada');
    expect(claude.create).not.toHaveBeenCalled();
  });

  it.each([
    [{ account_id: ACC, step: 'tercero' }],
    [{ account_id: 'no-uuid', step: 'primer_contacto' }],
    [{ account_id: ACC }],
    [{ account_id: ACC, step: 'primer_contacto', channel: 'fax' }],
    [{ account_id: ACC, step: 'primer_contacto', language: 'fr' }],
    [{ account_id: ACC, step: 'primer_contacto', instructions: 'x'.repeat(501) }],
  ])('validación #%# → 400', async (body) => {
    await post(body).expect(400);
    expect(claude.create).not.toHaveBeenCalled();
  });

  it('rechazo del modelo → 502', async () => {
    claude.create.mockResolvedValue(reply('', { stop_reason: 'refusal', content: [] }));
    const res = await post({ account_id: ACC, step: 'primer_contacto' }).expect(502);
    expect(res.body.message).toBe('No se pudo generar el mensaje; intenta de nuevo');
  });

  it('max_tokens → 502', async () => {
    claude.create.mockResolvedValue(reply('{"subject":null,"bo', { stop_reason: 'max_tokens' }));
    await post({ account_id: ACC, step: 'primer_contacto' }).expect(502);
  });

  it('JSON inválido → 502', async () => {
    claude.create.mockResolvedValue(reply('esto no es JSON'));
    await post({ account_id: ACC, step: 'primer_contacto' }).expect(502);
  });

  it('RateLimitError → 503 ocupado; AuthenticationError → 503 no configurado; otros → 502 sin filtrar detalles', async () => {
    claude.create.mockRejectedValueOnce(new Anthropic.RateLimitError(429, undefined, 'rate limited', new Headers()));
    const r1 = await post({ account_id: ACC, step: 'primer_contacto' }).expect(503);
    expect(r1.body.message).toBe('El generador está ocupado, intenta en un minuto');

    claude.create.mockRejectedValueOnce(new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key sk-ant-secreto', new Headers()));
    const r2 = await post({ account_id: ACC, step: 'primer_contacto' }).expect(503);
    expect(r2.body.message).toBe('El generador con IA no está configurado');
    expect(JSON.stringify(r2.body)).not.toContain('sk-ant');

    claude.create.mockRejectedValueOnce(new Anthropic.InternalServerError(500, undefined, 'upstream detalle interno', new Headers()));
    const r3 = await post({ account_id: ACC, step: 'primer_contacto' }).expect(502);
    expect(JSON.stringify(r3.body)).not.toContain('upstream');
  });

  it('límite por integrante: 20 generaciones en 10 min → la 21 es 429', async () => {
    claude.create.mockResolvedValue(reply({ subject: null, body: 'Hola', missing: [] }));
    for (let i = 0; i < 20; i++) await post({ account_id: ACC, step: 'primer_contacto' }).expect(200);
    const res = await post({ account_id: ACC, step: 'primer_contacto' }).expect(429);
    expect(res.body.message).toBe('Demasiadas generaciones seguidas; espera unos minutos');
    expect(claude.create).toHaveBeenCalledTimes(20);
  });

  describe('sin ANTHROPIC_API_KEY', () => {
    beforeEach(async () => {
      await app.close();
      await start(null);
    });

    it('503 con el mensaje del contrato', async () => {
      const res = await post({ account_id: ACC, step: 'primer_contacto' }).expect(503);
      expect(res.body.message).toBe('El generador con IA no está configurado');
      expect(fake.calls('accounts')).toHaveLength(0);
    });
  });
});
