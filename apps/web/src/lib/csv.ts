// Lectura de tablas pegadas o subidas (CSV / TSV) para importar prospectos.
// Todo ocurre en el navegador: el archivo nunca sale de aquí sin pasar por la revisión (dry_run).
import { CONTACT_CHANNELS, type AccountInput, type AccountKind, type ContactChannel } from "./types";

export type Delimiter = "," | ";" | "\t";

export interface ParsedTable {
  headers: string[];
  rows: string[][];
  delimiter: Delimiter;
}

/** Quita el BOM inicial (Excel lo agrega al guardar CSV UTF-8). */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Elige el separador más frecuente en la primera línea (fuera de comillas). Empate: tab > ; > , */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { "\t": 0, ";": 0, ",": 0 };
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && (ch === "\n" || ch === "\r")) {
      break;
    } else if (!inQuotes && (ch === "\t" || ch === ";" || ch === ",")) {
      counts[ch]++;
    }
  }
  const order: Delimiter[] = ["\t", ";", ","];
  return order.reduce((best, d) => (counts[d] > counts[best] ? d : best), order[0]);
}

/**
 * RFC 4180 tolerante: campos entre comillas con separadores, saltos de línea y comillas dobles escapadas ("").
 * Acepta CRLF, LF y CR. Devuelve todas las filas tal cual (incluidas las vacías).
 */
export function parseCsv(input: string, delimiter: Delimiter = detectDelimiter(stripBom(input))): string[][] {
  const text = stripBom(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field.trim() === "") {
      field = "";
      inQuotes = true;
      i++;
    } else if (ch === delimiter) {
      pushField();
      i++;
    } else if (ch === "\r" || ch === "\n") {
      pushRow();
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
    } else {
      field += ch;
      i++;
    }
  }
  if (field !== "" || row.length > 0) pushRow();
  return rows;
}

/** Primera fila = encabezados; quita filas vacías y recorta espacios. */
export function parseTable(text: string): ParsedTable {
  const clean = stripBom(text);
  const delimiter = detectDelimiter(clean);
  const all = parseCsv(clean, delimiter)
    .map((r) => r.map((c) => c.trim()))
    .filter((r) => r.some((c) => c !== ""));
  if (all.length === 0) return { headers: [], rows: [], delimiter };
  const [head, ...rest] = all;
  const width = head.length;
  return {
    headers: head,
    rows: rest.map((r) => (r.length >= width ? r.slice(0, width) : [...r, ...Array(width - r.length).fill("")])),
    delimiter,
  };
}

// ───────────── Mapeo de columnas ─────────────

export const IMPORT_FIELDS = [
  { key: "name", label: "Nombre" },
  { key: "kind", label: "Tipo" },
  { key: "country", label: "País" },
  { key: "city", label: "Ciudad" },
  { key: "region", label: "Región" },
  { key: "sector", label: "Sector" },
  { key: "website", label: "Sitio web" },
  { key: "email", label: "Correo" },
  { key: "phone", label: "Teléfono" },
  { key: "channel", label: "Canal" },
  { key: "offer", label: "Qué ofrecerle" },
  { key: "recent_award", label: "Contrato ganado" },
  { key: "award_month", label: "Mes del contrato" },
  { key: "source_url", label: "Enlace de origen" },
  { key: "platform", label: "Plataforma" },
  { key: "platform_url", label: "URL en la plataforma" },
  { key: "budget_min_usd", label: "Presupuesto mín. (USD)" },
  { key: "budget_max_usd", label: "Presupuesto máx. (USD)" },
  { key: "proposals_count", label: "Propuestas recibidas" },
  { key: "language", label: "Idioma" },
  { key: "owner", label: "Responsable (código)" },
  { key: "service_line", label: "Línea de servicio" },
  { key: "notes", label: "Notas" },
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number]["key"];
/** "" = Ignorar */
export type ColumnMapping = (ImportField | "")[];

export const IMPORT_FIELD_LABEL = Object.fromEntries(IMPORT_FIELDS.map((f) => [f.key, f.label])) as Record<ImportField, string>;

/** minúsculas, sin tildes, solo letras/números separados por un espacio */
export function normalizeHeader(h: string): string {
  return h
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Orden importante: lo específico antes que lo general (p. ej. "url plataforma" antes que "url";
// "ofertas recibidas" antes que "oferta"; "correo/sitio de la empresa" antes que "empresa").
const RULES: [ImportField, RegExp][] = [
  ["platform_url", /\b(url|enlace|link)\b.*\b(plataforma|platform|workana|freelancer|proyecto|project)\b|\b(plataforma|platform|project|proyecto)\b.*\b(url|enlace|link)\b/],
  ["website", /\b(sitio|website|web|pagina|dominio|domain|site)\b/],
  ["source_url", /\b(url|enlace|link)\b/],
  ["email", /\b(correo|email|e mail|mail)\b/],
  ["phone", /\b(telefono|phone|tel|celular|movil|mobile|whatsapp)\b/],
  ["proposals_count", /\b(propuestas|proposals|bids|pujas|ofertas recibidas)\b/],
  ["budget_min_usd", /\b(presupuesto|budget)\b.*\b(min|minimo|minimum|desde|from)\b|\b(min|minimo|minimum)\b.*\b(presupuesto|budget)\b/],
  ["budget_max_usd", /\b(presupuesto|budget)\b/],
  ["offer", /\b(oferta|offer|que ofrecer|ofrecerle|ofrecer)\b/],
  ["award_month", /\b(mes|month)\b/],
  ["recent_award", /\b(contrato|award|adjudicacion|objeto|contract)\b/],
  ["sector", /\b(sector|actividad|industria|industry|rubro|giro|ciiu)\b/],
  ["country", /\b(pais|country|nacion|nation)\b/],
  ["city", /\b(ciudad|city|municipio|town|localidad)\b/],
  ["region", /\b(region)\b/],
  ["channel", /\b(canal|channel)\b/],
  ["language", /\b(idioma|language|lengua)\b/],
  ["owner", /\b(responsable|owner|asignado)\b/],
  ["service_line", /\b(linea|line|servicio|service)\b/],
  ["platform", /\b(plataforma|platform)\b/],
  ["kind", /^(tipo|kind|type|tipo de cuenta)$/],
  ["notes", /\b(notas|nota|notes|observaciones|comentarios|comments)\b/],
  [
    "name",
    /\b(nombre|name|empresa|company|razon social|organizacion|organization|cliente|proveedor|supplier|recipient|awardee|contratista|titulo|title|proyecto|project|compania)\b/,
  ],
];

export function guessField(header: string): ImportField | "" {
  const h = normalizeHeader(header);
  if (!h) return "";
  for (const [field, re] of RULES) if (re.test(h)) return field;
  return "";
}

/** Un campo por columna; si dos columnas apuntan al mismo campo, gana la primera. */
export function autoMap(headers: string[]): ColumnMapping {
  const used = new Set<ImportField>();
  return headers.map((h) => {
    const f = guessField(h);
    if (!f || used.has(f)) return "";
    used.add(f);
    return f;
  });
}

// ───────────── Valores ─────────────

/** "USD 1,500" / "1.500" / "$ 2.500,50" / "1500" → número; inválido → null */
export function parseLooseNumber(value: string): number | null {
  let v = value.replace(/usd|cop|us\$|\$|€|£|\s|\u00a0/gi, "");
  if (!v || !/\d/.test(v)) return null;
  if (v.includes(",") && v.includes(".")) {
    // el último separador es el decimal
    v = v.lastIndexOf(",") > v.lastIndexOf(".") ? v.replace(/\./g, "").replace(",", ".") : v.replace(/,/g, "");
  } else if (v.includes(",")) {
    v = /,\d{3}$/.test(v) ? v.replace(/,/g, "") : v.replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(v)) {
    v = v.replace(/\./g, ""); // 1.500 / 1.500.000: miles es-CO
  }
  if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function plain(v: string) {
  return normalizeHeader(v);
}

export function parseKind(v: string): AccountKind | null {
  const p = plain(v);
  if (!p) return null;
  if (/proyecto|project|abierto|freelance|open/.test(p)) return "proyecto_abierto";
  if (/empresa|company|cuenta|organizacion|organization/.test(p)) return "empresa";
  return null;
}

const CHANNEL_ALIASES: Record<string, ContactChannel> = {
  correo: "correo", email: "correo", "e mail": "correo", mail: "correo",
  formulario: "formulario", form: "formulario", "formulario web": "formulario", "web form": "formulario",
  telefono: "telefono", phone: "telefono", llamada: "telefono", tel: "telefono",
  whatsapp: "whatsapp", wa: "whatsapp",
  linkedin: "linkedin",
  plataforma: "plataforma", platform: "plataforma", workana: "plataforma", freelancer: "plataforma",
};

export function parseChannel(v: string): ContactChannel | null {
  const p = plain(v);
  if ((CONTACT_CHANNELS as readonly string[]).includes(p)) return p as ContactChannel;
  return CHANNEL_ALIASES[p] ?? null;
}

export function parseLanguage(v: string): string | null {
  const p = plain(v);
  if (!p) return null;
  if (/^(es|espanol|spanish|castellano)$/.test(p)) return "es";
  if (/^(en|ingles|english)$/.test(p)) return "en";
  if (/^(de|aleman|german|deutsch)$/.test(p)) return "de";
  return null;
}

export interface MapContext {
  members?: { id: string; code: string; full_name: string }[];
  lines?: { id: number; name: string }[];
}

/**
 * Convierte las filas a `AccountInput` según el mapeo. Los vacíos no se envían.
 * `kind`: el de la columna; si no hay, `proyecto_abierto` cuando trae URL de plataforma, si no `empresa`.
 * Responsable por código (JP, SM…) o nombre; línea por número (1–6) o nombre.
 */
export function rowsToAccountInputs(table: Pick<ParsedTable, "rows">, mapping: ColumnMapping, ctx: MapContext = {}): AccountInput[] {
  return table.rows.map((cells) => {
    const out: AccountInput = {};
    const rec = out as Record<string, unknown>;
    mapping.forEach((field, col) => {
      if (!field) return;
      const raw = (cells[col] ?? "").trim();
      if (!raw) return;
      switch (field) {
        case "kind": {
          const k = parseKind(raw);
          if (k) out.kind = k;
          break;
        }
        case "channel": {
          const c = parseChannel(raw);
          if (c) out.channel = c;
          break;
        }
        case "language": {
          const l = parseLanguage(raw);
          if (l) out.language = l;
          break;
        }
        case "budget_min_usd":
        case "budget_max_usd": {
          const n = parseLooseNumber(raw);
          if (n !== null) rec[field] = n;
          break;
        }
        case "proposals_count": {
          const n = parseLooseNumber(raw);
          if (n !== null) out.proposals_count = Math.round(n);
          break;
        }
        case "owner": {
          const p = plain(raw);
          const m = ctx.members?.find((x) => plain(x.code) === p || plain(x.full_name) === p);
          if (m) out.owner_id = m.id;
          break;
        }
        case "service_line": {
          const id = Number(raw);
          const line =
            Number.isInteger(id) && id >= 1 && id <= 6
              ? { id }
              : ctx.lines?.find((l) => plain(l.name) === plain(raw) || plain(l.name).startsWith(plain(raw)));
          if (line) out.service_line_id = line.id;
          break;
        }
        default:
          rec[field] = raw;
      }
    });
    if (!out.kind) out.kind = out.platform_url ? "proyecto_abierto" : "empresa";
    return out;
  });
}
