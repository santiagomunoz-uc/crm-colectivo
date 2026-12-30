/**
 * Instrucción final que se agrega al mensaje del usuario cuando el motor es un CLI: no hay salida estructurada
 * ni herramienta propia, así que se pide un único objeto JSON y el worker lo extrae del texto.
 */
import { MESSAGE_OUTPUT_SCHEMA } from '../ai.constants';
import { REPORT_TOOL_SCHEMA } from '../../prospecting/search/search.constants';

const schemaText = (schema: unknown) => JSON.stringify(schema, null, 2);

export const MESSAGE_JSON_INSTRUCTION = [
  '',
  '<formato_de_respuesta>',
  'Responde SOLO con un objeto JSON (sin texto antes ni después, sin bloques de código) que cumpla este esquema:',
  schemaText(MESSAGE_OUTPUT_SCHEMA),
  'subject: asunto si el canal es correo; null en los demás canales. body: el mensaje completo. ' +
    'missing: lista de los datos que no tenías y dejaste entre [corchetes], por ejemplo "[nombre]".',
  'No uses herramientas: todo lo que necesitas está en este mensaje.',
  '</formato_de_respuesta>',
].join('\n');

/** Esquema de `reportar_candidatos` sin las descripciones duplicadas en el texto (ya van en el esquema). */
export function searchJsonInstruction(maxResults: number): string {
  return [
    '',
    '<formato_de_respuesta>',
    'En este entorno no existe la herramienta reportar_candidatos: en su lugar, cuando termines de buscar, entrega la lista ' +
      'final como tu última respuesta.',
    'Usa la búsqueda web (WebSearch) y la lectura de páginas (WebFetch) para encontrar la evidencia; cita en source_url la URL ' +
      'exacta de la página donde la viste (http o https), nunca una URL inventada ni una página de resultados del buscador.',
    `Entrega como máximo ${maxResults} candidatos.`,
    'Responde SOLO con un objeto JSON (sin texto antes ni después, sin bloques de código) que cumpla este esquema ' +
      '(todos los campos son obligatorios; los que no conozcas van en null):',
    schemaText(REPORT_TOOL_SCHEMA),
    'Si no encuentras prospectos con evidencia, responde {"candidates": []}.',
    '</formato_de_respuesta>',
  ].join('\n');
}
