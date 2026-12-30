import fs from "fs";
import path from "path";
import {
  ACTIVITY_TYPE_LABEL,
  BILLING_LABEL,
  CHANNEL_LABEL,
  FUNNEL_GOALS,
  LEAD_STATUS_COLOR,
  LEAD_STATUS_LABEL,
  MEMBER_COLOR_FALLBACK,
  MIN_HOURLY_RATE_COP,
  OPEN_PROJECT_STATUSES,
  PACKAGE_LABEL,
  PACKAGE_LINES,
  PROJECT_STATUS_COLOR,
  PROJECT_STATUS_LABEL,
  SERVICE_LINE_FALLBACK,
  TASK_STATUS_LABEL,
} from "./labels";
import {
  ACTIVITY_TYPES,
  BILLING_TYPES,
  CONTACT_CHANNELS,
  LEAD_STATUSES,
  PACKAGE_TYPES,
  PROJECT_STATUSES,
  TASK_STATUSES,
} from "./types";

// Fuente de verdad: el esquema SQL del repo (si existe en este checkout).
const schemaPath = path.resolve(__dirname, "../../../../supabase/migrations/0001_schema.sql");
const schema = fs.existsSync(schemaPath) ? fs.readFileSync(schemaPath, "utf8") : null;

function sqlEnum(name: string): string[] {
  const m = schema!.match(new RegExp(`create type ${name} as enum \\(([\\s\\S]*?)\\);`, "i"));
  if (!m) throw new Error(`enum ${name} no encontrado`);
  return Array.from(m[1].matchAll(/'([^']+)'/g)).map((x) => x[1]);
}

const maybe = schema ? describe : describe.skip;

maybe("los enums de la web coinciden con supabase/migrations/0001_schema.sql", () => {
  it.each([
    ["lead_status", LEAD_STATUSES],
    ["project_status", PROJECT_STATUSES],
    ["contact_channel", CONTACT_CHANNELS],
    ["activity_type", ACTIVITY_TYPES],
    ["billing_type", BILLING_TYPES],
    ["package_type", PACKAGE_TYPES],
    ["task_status", TASK_STATUSES],
  ])("%s", (name, values) => {
    expect([...values]).toEqual(sqlEnum(name));
  });
});

describe("etiquetas en español (CONTRACT.md → Textos de la interfaz)", () => {
  it("lead_status", () => {
    expect(LEAD_STATUS_LABEL).toEqual({
      frio: "En frío",
      contactado: "Contactado",
      seguimiento_1: "Seguimiento 1 (día 3)",
      seguimiento_2: "Seguimiento 2 (día 7)",
      respondio: "Respondió",
      diagnostico: "Diagnóstico",
      cotizacion: "Cotización",
      ganado: "Ganado",
      perdido: "Perdido",
      descartado: "Descartado",
    });
  });
  it("project_status", () => {
    expect(PROJECT_STATUS_LABEL).toEqual({
      propuesta: "Propuesta",
      anticipo_pendiente: "Anticipo pendiente",
      en_curso: "En curso",
      revision: "Revisión",
      entregado: "Entregado",
      soporte: "Soporte (15 días)",
      cerrado: "Cerrado",
      cancelado: "Cancelado",
    });
  });
  it("todo valor de enum tiene etiqueta y color no vacíos", () => {
    for (const s of LEAD_STATUSES) {
      expect(LEAD_STATUS_LABEL[s]).toBeTruthy();
      expect(LEAD_STATUS_COLOR[s]).toMatch(/^#[0-9A-F]{6}$/i);
    }
    for (const s of PROJECT_STATUSES) {
      expect(PROJECT_STATUS_LABEL[s]).toBeTruthy();
      expect(PROJECT_STATUS_COLOR[s]).toMatch(/^#[0-9A-F]{6}$/i);
    }
    for (const c of CONTACT_CHANNELS) expect(CHANNEL_LABEL[c]).toBeTruthy();
    for (const a of ACTIVITY_TYPES) expect(ACTIVITY_TYPE_LABEL[a]).toBeTruthy();
    for (const b of BILLING_TYPES) expect(BILLING_LABEL[b]).toBeTruthy();
    for (const t of TASK_STATUSES) expect(TASK_STATUS_LABEL[t]).toBeTruthy();
    for (const p of PACKAGE_TYPES) expect(PACKAGE_LABEL[p]).toBeTruthy();
  });
});

describe("paquetes → líneas de servicio (CONTRACT.md)", () => {
  it("mapeo exacto y en orden", () => {
    expect(PACKAGE_LINES.flota_al_dia).toEqual([3, 4, 2]);
    expect(PACKAGE_LINES.taller_en_regla).toEqual([4, 1, 2]);
    expect(PACKAGE_LINES.llave_en_mano).toEqual([1, 5, 2, 4]);
    expect(PACKAGE_LINES.a_medida).toEqual([]);
  });
  it("todas las líneas de los paquetes existen en el catálogo", () => {
    const ids = new Set(SERVICE_LINE_FALLBACK.map((l) => l.id));
    for (const lines of Object.values(PACKAGE_LINES)) for (const id of lines) expect(ids.has(id)).toBe(true);
  });
});

describe("catálogos y reglas de respaldo", () => {
  it("líneas de servicio 1..6 con colores del contrato", () => {
    expect(SERVICE_LINE_FALLBACK.map((l) => [l.id, l.color])).toEqual([
      [1, "#2A7F86"],
      [2, "#E8793A"],
      [3, "#3D5A8A"],
      [4, "#4E8A3A"],
      [5, "#7A4E8A"],
      [6, "#6B7A99"],
    ]);
  });
  it("colores de integrantes", () => {
    expect(MEMBER_COLOR_FALLBACK).toEqual({ JP: "#2A7F86", SM: "#E8793A", SO: "#3D5A8A", MO: "#4E8A3A" });
  });
  it("meta del embudo y tarifa mínima", () => {
    expect(FUNNEL_GOALS).toEqual({ contacted: 50, diagnostics: 10, quotes: 3, won: 1 });
    expect(MIN_HOURLY_RATE_COP).toBe(42000);
  });
  it("proyectos abiertos excluyen cerrado y cancelado", () => {
    expect(OPEN_PROJECT_STATUSES).not.toContain("cerrado");
    expect(OPEN_PROJECT_STATUSES).not.toContain("cancelado");
    expect(OPEN_PROJECT_STATUSES).toHaveLength(PROJECT_STATUSES.length - 2);
  });
});
