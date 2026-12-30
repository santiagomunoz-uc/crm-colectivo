import { extractLastJsonObject, parseCliOutput } from '../src/extract';

describe('extracción de JSON', () => {
  it('objeto directo', () => {
    expect(parseCliOutput('{"subject":null,"body":"hola","missing":[]}')).toEqual({ ok: true, value: { subject: null, body: 'hola', missing: [] } });
  });

  it('sobre de claude -p --output-format json con bloque ```json', () => {
    const env = { type: 'result', subtype: 'success', is_error: false, session_id: 'x', result: 'Claro:\n```json\n{"body":"hola","missing":[]}\n```' };
    expect(parseCliOutput(JSON.stringify(env))).toEqual({ ok: true, value: { body: 'hola', missing: [] } });
  });

  it('sobre con error → mensaje corto', () => {
    const env = { type: 'result', subtype: 'error_max_turns', is_error: true, result: '' };
    expect(parseCliOutput(JSON.stringify(env))).toEqual({ ok: false, error: 'El CLI de IA informó un error (error_max_turns)' });
  });

  it('texto antes y después; se queda con el ÚLTIMO objeto válido', () => {
    const text = 'Borrador {"body":"uno"} y luego el final:\n{"body":"dos","missing":["[nombre]"]}\nCualquier {cosa} al final.';
    expect(extractLastJsonObject(text)).toEqual({ body: 'dos', missing: ['[nombre]'] });
  });

  it('llaves y comillas escapadas dentro de cadenas', () => {
    const obj = { body: 'Hola {nombre}, "cita" } y \\ barra', missing: ['{x}'] };
    expect(extractLastJsonObject(`Respuesta: ${JSON.stringify(obj)} fin`)).toEqual(obj);
  });

  it('objetos anidados y llave suelta antes del JSON', () => {
    const obj = { candidates: [{ name: 'A', meta: { k: 1 } }] };
    expect(extractLastJsonObject(`Uso una { suelta y luego ${JSON.stringify(obj)}`)).toEqual(obj);
  });

  it('sin JSON o salida vacía → error', () => {
    expect(parseCliOutput('no hay nada aquí')).toEqual({ ok: false, error: 'La IA no devolvió un JSON válido' });
    expect(parseCliOutput('  ')).toEqual({ ok: false, error: 'El CLI de IA no devolvió nada' });
    expect(parseCliOutput('[1,2]')).toEqual({ ok: false, error: 'La IA no devolvió un JSON válido' });
  });
});
