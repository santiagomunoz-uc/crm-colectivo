import { startOfToday } from '../../common/calc';
import { CARROCERIAS_HINT, REPORT_TOOL_SCHEMA } from './search.constants';
import { cleanText, conflictHint, corporateEmail, httpUrl, phoneNumber, postProcessCandidates, websiteUrl } from './search.postprocess';
import { buildSearchUserMessage, SEARCH_SYSTEM_PROMPT } from './search.prompt';
import { buildSearchTools, countWebSearches } from './search.service';

const base = {
  name: 'Metalmecánica Andina SAS',
  kind: 'empresa',
  country: 'Colombia',
  city: 'Bogotá',
  region: 'Cundinamarca',
  sector: 'Estructuras metálicas',
  website: 'https://andina.test',
  source: 'SECOP II',
  source_url: 'https://www.secop.gov.co/proceso/123',
  signal: 'Ganó un contrato de puentes peatonales',
  recent_award: 'Puentes peatonales, IDU, 2026-11',
  offer: 'Planos de taller',
  service_line_id: 1,
  confidence: 'alta',
  conflict_note: null,
};
const opts = (over: Partial<Parameters<typeof postProcessCandidates>[1]> = {}) => ({ maxResults: 10, existing: [], ...over });

describe('postProcessCandidates', () => {
  it('limpia y asigna index; forma del contrato', () => {
    const [c] = postProcessCandidates([base], opts());
    expect(c).toEqual({
      index: 0,
      name: 'Metalmecánica Andina SAS',
      kind: 'empresa',
      country: 'Colombia',
      city: 'Bogotá',
      region: 'Cundinamarca',
      sector: 'Estructuras metálicas',
      website: 'https://andina.test/',
      email: null,
      phone: null,
      contact_url: null,
      source: 'SECOP II',
      source_url: 'https://www.secop.gov.co/proceso/123',
      signal: 'Ganó un contrato de puentes peatonales',
      recent_award: 'Puentes peatonales, IDU, 2026-11',
      offer: 'Planos de taller',
      service_line_id: 1,
      confidence: 'alta',
      duplicate: null,
      conflict_hint: null,
    });
    expect(c).not.toHaveProperty('conflict_note');
  });

  it('descarta sin nombre o sin source_url http/https', () => {
    const out = postProcessCandidates(
      [
        { ...base, name: '   ' },
        { ...base, name: 'B', source_url: null },
        { ...base, name: 'C', source_url: 'ftp://x.test/a' },
        { ...base, name: 'D', source_url: 'javascript:alert(1)' },
        { ...base, name: 'E', source_url: 'no es url' },
        'basura',
        null,
        { ...base, name: 'Válida', website: null },
      ],
      opts(),
    );
    expect(out.map((c) => c.name)).toEqual(['Válida']);
    expect(out[0].index).toBe(0);
  });

  it('quita duplicados dentro de la respuesta (nombre normalizado, dominio, enlace del proyecto)', () => {
    const out = postProcessCandidates(
      [
        base,
        { ...base, name: 'METALMECANICA ANDINA S.A.S.', website: null }, // nombre
        { ...base, name: 'Otra marca', website: 'http://www.andina.test/contacto' }, // dominio
        { ...base, name: 'Proyecto Workana: planos', kind: 'proyecto_abierto', website: null, source: 'Workana', source_url: 'https://www.workana.com/job/planos?ref=1' },
        { ...base, name: 'Proyecto Workana: planos de nuevo', kind: 'proyecto_abierto', website: null, source: 'Workana', source_url: 'https://www.workana.com/job/planos' }, // enlace
        { ...base, name: 'Distinta', website: 'https://distinta.test' },
      ],
      opts(),
    );
    expect(out.map((c) => c.name)).toEqual(['Metalmecánica Andina SAS', 'Proyecto Workana: planos', 'Distinta']);
    expect(out.map((c) => c.index)).toEqual([0, 1, 2]);
  });

  it('marca duplicados contra la BD con su motivo', () => {
    const existing = [
      { id: 'a1', name: 'Metalmecanica Andina', website: null, email: null, platform_url: null },
      { id: 'a2', name: 'Cuenta X', website: 'https://distinta.test', email: null, platform_url: null },
      { id: 'a3', name: 'Proyecto viejo', website: null, email: null, platform_url: 'https://www.workana.com/job/planos' },
    ];
    const out = postProcessCandidates(
      [
        base,
        { ...base, name: 'Distinta', website: 'distinta.test' },
        { ...base, name: 'Proyecto nuevo', kind: 'proyecto_abierto', website: null, source_url: 'https://www.workana.com/job/planos/' },
        { ...base, name: 'Nueva', website: 'https://nueva.test' },
      ],
      opts({ existing }),
    );
    expect(out.map((c) => c.duplicate)).toEqual([
      { id: 'a1', name: 'Metalmecanica Andina', reason: 'nombre' },
      { id: 'a2', name: 'Cuenta X', reason: 'dominio' },
      { id: 'a3', name: 'Proyecto viejo', reason: 'enlace' },
      null,
    ]);
  });

  it('conflict_hint: carrocerías determinista; si no, la nota del modelo', () => {
    const out = postProcessCandidates(
      [
        { ...base, name: 'Carrocerías del Norte', website: null },
        { ...base, name: 'Taller Uno', sector: 'Fabricación de CARROCERIAS', website: null },
        { ...base, name: 'Taller Dos', website: null, conflict_note: 'Cliente del empleador de Sara' },
      ],
      opts(),
    );
    expect(out.map((c) => c.conflict_hint)).toEqual([CARROCERIAS_HINT, CARROCERIAS_HINT, 'Cliente del empleador de Sara']);
  });

  it('enums inválidos → valores seguros; línea fuera de rango → null; kind del filtro como respaldo', () => {
    const [c] = postProcessCandidates(
      [{ ...base, kind: 'persona', source: 'LinkedIn', confidence: 'altísima', service_line_id: 9 }],
      opts({ kind: 'proyecto_abierto' }),
    );
    expect(c).toMatchObject({ kind: 'proyecto_abierto', source: 'Otro', confidence: 'baja', service_line_id: null });
  });

  it('quita correos de los textos y no acepta correos como sitio web', () => {
    const [c] = postProcessCandidates(
      [{ ...base, signal: 'Escribir a gerente@andina.test por el contrato', website: 'ventas@andina.test' }],
      opts(),
    );
    expect(c.signal).toBe('Escribir a por el contrato');
    expect(c.website).toBeNull();
  });

  it('corta a max_results después de descartar', () => {
    const list = Array.from({ length: 20 }, (_, i) => ({ ...base, name: `Empresa ${i}`, website: `https://e${i}.test` }));
    list.unshift({ ...base, name: '', website: '' });
    const out = postProcessCandidates(list, opts({ maxResults: 5 }));
    expect(out).toHaveLength(5);
    expect(out[0].name).toBe('Empresa 0');
  });
});

describe('ayudantes', () => {
  it('httpUrl / websiteUrl / cleanText', () => {
    expect(httpUrl('https://a.test/x')).toBe('https://a.test/x');
    expect(httpUrl('https://user:pw@a.test')).toBeNull();
    expect(httpUrl('http://localhost')).toBeNull();
    expect(websiteUrl('andina.test')).toBe('https://andina.test/');
    expect(websiteUrl('mailto:x@y.test')).toBeNull();
    expect(cleanText('  a   b  ')).toBe('a b');
    expect(cleanText('x'.repeat(400))!.length).toBe(300);
    expect(cleanText(42)).toBeNull();
  });

  it('conflictHint mira nombre, sector, señal y oferta', () => {
    expect(conflictHint({ offer: 'Planos para carrocería' })).toBe(CARROCERIAS_HINT);
    expect(conflictHint({ name: 'Otra', conflict_note: '  ' })).toBeNull();
  });

  it('startOfToday usa el día de Bogotá', () => {
    // 2026-12-22 03:00 UTC = 2026-12-21 22:00 en Bogotá
    expect(startOfToday(new Date('2026-12-22T03:00:00Z')).toISOString()).toBe('2026-12-21T05:00:00.000Z');
    expect(startOfToday(new Date('2026-12-22T15:00:00Z')).toISOString()).toBe('2026-12-22T05:00:00.000Z');
  });

  it('countWebSearches: bloques server_tool_use o usage, el mayor', () => {
    const msg = (content: any[], usage: any = {}) => ({ content, usage }) as any;
    expect(countWebSearches(msg([{ type: 'server_tool_use', name: 'web_search' }, { type: 'server_tool_use', name: 'web_fetch' }, { type: 'text' }]))).toBe(1);
    expect(countWebSearches(msg([], { server_tool_use: { web_search_requests: 3 } }))).toBe(3);
  });
});

describe('prompt y herramientas', () => {
  it('el prompt de sistema es estable (sin fechas ni datos de la petición) y trae las reglas clave', () => {
    expect(SEARCH_SYSTEM_PROMPT).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    for (const rule of ['Nunca recojas datos de personas', 'URL exacta', 'Nunca inventes', 'carrocerías', 'no confiable', 'reportar_candidatos', 'últimos 3 meses']) {
      expect(SEARCH_SYSTEM_PROMPT).toContain(rule);
    }
    // Mismo texto en cada import (sin interpolar nada variable).
    jest.isolateModules(() => {
      const again = require('./search.prompt') as typeof import('./search.prompt');
      expect(again.SEARCH_SYSTEM_PROMPT).toBe(SEARCH_SYSTEM_PROMPT);
    });
  });

  it('el mensaje del usuario lleva consulta, filtros, máximo y fecha', () => {
    const user = buildSearchUserMessage({
      query: 'talleres de mecanizado',
      region: 'Colombia',
      kind: 'empresa',
      serviceLine: { id: 3, name: 'Mantenimiento y flotas' },
      maxResults: 7,
      today: '2026-12-22',
    });
    expect(user).toContain('Consulta: talleres de mecanizado');
    expect(user).toContain('Región: Colombia');
    expect(user).toContain('3. Mantenimiento y flotas');
    expect(user).toContain('Máximo de candidatos: 7');
    expect(user).toContain('2026-12-22');
  });

  it('esquema estricto: additionalProperties false en todos los objetos y todo requerido', () => {
    expect(REPORT_TOOL_SCHEMA.additionalProperties).toBe(false);
    const item = REPORT_TOOL_SCHEMA.properties.candidates.items;
    expect(item.additionalProperties).toBe(false);
    expect([...item.required].sort()).toEqual(Object.keys(item.properties).sort());
    for (const k of ['index', 'duplicate', 'conflict_hint']) expect(item.properties).not.toHaveProperty(k);
    expect(item.properties.kind.enum).toEqual(['empresa', 'proyecto_abierto']);
    expect(item.properties.city.type).toEqual(['string', 'null']);
  });

  it('herramientas: web_search_20260318 con max_uses 5; ubicación Bogotá solo para Colombia; reportar_candidatos strict', () => {
    const [web, report] = buildSearchTools('Colombia') as any[];
    expect(web).toEqual({
      type: 'web_search_20260318',
      name: 'web_search',
      max_uses: 5,
      user_location: { type: 'approximate', country: 'CO', timezone: 'America/Bogota' },
    });
    expect(report).toMatchObject({ name: 'reportar_candidatos', strict: true });
    expect((buildSearchTools('Europa') as any[])[0]).not.toHaveProperty('user_location');
    expect((buildSearchTools(undefined) as any[])[0]).not.toHaveProperty('user_location');
  });
});

describe('contacto corporativo de los candidatos', () => {
  it.each(['info@geoambiental.com.co', 'Contacto@Empresa.co', 'mailto:ventas@acme.com', 'comercial.bogota@acme.com', 'servicioalcliente@acme.com', 'ofertes@nexus.com', 'ausschreibung@prounix.de', 'modulnor@modulnor.com', 'mail@optimizer.pt'])(
    'acepta el buzón de empresa %s',
    (e) => expect(corporateEmail(e)).toBe(e.toLowerCase().replace('mailto:', '')),
  );
  it.each(['juan.perez@acme.com', 'jperez@acme.com', 'jperez@gmail.com', 'gmail@gmail.com', 'no-es-correo', '', null, 42])('descarta %p (persona o inválido)', (e) =>
    expect(corporateEmail(e)).toBeNull(),
  );
  it.each(['+57 (607) 582 8484', '601 745 2020 ext. 112', '3001234567'])('acepta el teléfono %s', (p) => expect(phoneNumber(p)).toBe(p));
  it.each(['123', 'llamar al gerente', '+57 601 abc 2020', null])('descarta el teléfono %p', (p) => expect(phoneNumber(p)).toBeNull());

  it('el esquema exige email, phone y contact_url (nullable) y el prompt pide buscar el sitio propio', () => {
    const item = REPORT_TOOL_SCHEMA.properties.candidates.items;
    expect(item.required).toEqual(expect.arrayContaining(['email', 'phone', 'contact_url']));
    expect(SEARCH_SYSTEM_PROMPT).toMatch(/busca el sitio propio de la empresa/);
  });

  it('postProcess limpia el contacto: correo personal fuera, formulario http solo', () => {
    const [c] = postProcessCandidates(
      [{ name: 'Geoambiental S.A.S.', kind: 'empresa', country: 'Colombia', source: 'Otro', source_url: 'https://corponor.gov.co/x',
        signal: 's', offer: 'o', confidence: 'alta', email: 'pedro.gomez@geo.co', phone: '+57 607 5828484', contact_url: 'javascript:alert(1)' }],
      { maxResults: 5, existing: [] },
    );
    expect(c).toMatchObject({ email: null, phone: '+57 607 5828484', contact_url: null });
  });
});
