/** Búsqueda de prospectos en internet con IA (CONTRACT.md · Búsqueda de prospectos en internet con IA). */

export const SEARCH_DAILY_LIMIT = 10;
export const SEARCH_MAX_TOKENS = 16000;
export const SEARCH_EFFORT = 'medium' as const;
/** Usos máximos de `web_search` por búsqueda. */
export const SEARCH_WEB_MAX_USES = 5;
/** Reanudaciones máximas ante `pause_turn`. */
export const SEARCH_MAX_RESUMES = 3;
/**
 * Presupuesto total de tiempo para todas las llamadas al modelo (la función de Vercel corta a los 120 s).
 * Cada petición recibe como timeout lo que queda de este presupuesto y no se reintenta.
 */
export const SEARCH_TIME_BUDGET_MS = 110_000;
/** Si queda menos que esto del presupuesto, no se reanuda un `pause_turn`. */
export const SEARCH_MIN_REQUEST_MS = 5_000;

export const SEARCH_USAGE_KIND = 'busqueda';
export const SEARCH_IMPORT_SOURCE = 'Búsqueda IA';
export const REPORT_TOOL_NAME = 'reportar_candidatos';

export const SEARCH_REGIONS = ['Colombia', 'Latinoamérica', 'Europa', 'EE. UU. y Canadá'] as const;
export type SearchRegion = (typeof SEARCH_REGIONS)[number];

export const CANDIDATE_SOURCES = [
  'SECOP II',
  'TED',
  'USAspending',
  'Contracts Finder',
  'Workana',
  'Freelancer.com',
  'Directorio',
  'Otro',
] as const;
export type CandidateSource = (typeof CANDIDATE_SOURCES)[number];

export const CANDIDATE_CONFIDENCE = ['alta', 'media', 'baja'] as const;
export type CandidateConfidence = (typeof CANDIDATE_CONFIDENCE)[number];

export const SEARCH_MESSAGES = {
  limit: `Llegaste al límite de ${SEARCH_DAILY_LIMIT} búsquedas por hoy`,
  failed: 'No se pudo completar la búsqueda; intenta de nuevo',
  noMember: 'Solo los integrantes pueden buscar prospectos',
} as const;

/** Aviso determinista de conflicto (carrocerías → empleo de Juan Pablo). */
export const CARROCERIAS_RE = /carrocer/i;
export const CARROCERIAS_HINT = 'Carrocerías: choca con el empleo de Juan Pablo; no contactar sin hablarlo antes';

const nullableString = { type: ['string', 'null'] } as const;

/**
 * Esquema de `reportar_candidatos` (`strict: true`). Todos los campos son obligatorios; los opcionales aceptan null.
 * Sin palabras clave de rango/longitud (no las admite el modo estricto): los límites se aplican en el servidor.
 */
export const REPORT_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['candidates'],
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'name', 'kind', 'country', 'city', 'region', 'sector', 'website', 'source', 'source_url',
          'email', 'phone', 'contact_url', 'signal', 'recent_award', 'offer', 'service_line_id', 'confidence', 'conflict_note',
        ],
        properties: {
          name: { type: 'string', description: 'Nombre de la organización (nunca de una persona)' },
          kind: { type: 'string', enum: ['empresa', 'proyecto_abierto'] },
          country: { type: 'string' },
          city: nullableString,
          region: { ...nullableString, description: 'Departamento, estado o provincia' },
          sector: nullableString,
          website: { ...nullableString, description: 'Sitio web de la organización, si se vio' },
          email: { ...nullableString, description: 'Correo corporativo genérico publicado por la organización (info@, contacto@, ventas@, comercial@…); nunca el de una persona' },
          phone: { ...nullableString, description: 'Teléfono o PBX de la organización publicado en su sitio o en un directorio; nunca un celular personal' },
          contact_url: { ...nullableString, description: 'URL de la página de contacto o del formulario de la organización' },
          source: { type: 'string', enum: [...CANDIDATE_SOURCES] },
          source_url: { type: 'string', description: 'URL exacta de la página donde se vio la evidencia' },
          signal: { type: 'string', description: 'Por qué es prospecto, una frase' },
          recent_award: { ...nullableString, description: 'Contrato ganado reciente (objeto, entidad, fecha), si aplica' },
          offer: { type: 'string', description: 'Qué ofrecerle, una frase' },
          service_line_id: { type: ['integer', 'null'], description: 'Línea de servicio 1–6 que encaja' },
          confidence: { type: 'string', enum: [...CANDIDATE_CONFIDENCE] },
          conflict_note: { ...nullableString, description: 'Posible conflicto con el empleo de un integrante, o null' },
        },
      },
    },
  },
} as const;

export const REPORT_TOOL_DESCRIPTION =
  'Entrega la lista final de prospectos encontrados. Llámala una sola vez, al final, con todos los candidatos ' +
  '(o con una lista vacía si no encontraste ninguno con evidencia).';
