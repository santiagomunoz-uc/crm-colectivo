import { computeQualification, countdownText, daysUntil, qualificationOf, verifiedText } from "./prospecting";
import { account } from "@/test/fixtures";

describe("computeQualification (misma regla que la API)", () => {
  it("cuenta los seis chequeos y exige canal + responsable + oferta sin conflicto", () => {
    const a = account({ offer: "Plan de mantenimiento", conflict: false });
    const q = computeQualification(a, [{ is_decision_maker: true }]);
    expect(q.score).toBe(6);
    expect(q.ready).toBe(true);
    expect(q.checks.map((c) => c.key)).toEqual(["senal", "linea", "canal", "responsable", "oferta", "decisor"]);
  });

  it("sin oferta ni decisor no está listo; con conflicto nunca", () => {
    const a = account({ offer: null });
    expect(computeQualification(a)).toMatchObject({ score: 4, ready: false });
    expect(computeQualification(account({ offer: "x", conflict: true })).ready).toBe(false);
  });

  it("canal exige un medio además del canal", () => {
    const a = account({ channel: "correo", email: null, phone: null, website: null, platform_url: null });
    expect(computeQualification(a).checks.find((c) => c.key === "canal")?.ok).toBe(false);
  });

  it("qualificationOf prefiere la de la API", () => {
    const fromApi = { score: 1, ready: false, checks: [] };
    expect(qualificationOf(account({ qualification: fromApi }))).toBe(fromApi);
  });
});

describe("fechas", () => {
  const now = new Date(2026, 11, 22, 10, 0);
  it("cuenta regresiva", () => {
    expect(daysUntil("2027-01-29", now)).toBe(38);
    expect(countdownText("2027-01-29", now)).toBe("Faltan 38 días");
    expect(countdownText("2026-12-23", now)).toBe("Vence mañana");
    expect(countdownText("2026-12-22", now)).toBe("Vence hoy");
    expect(countdownText("2026-12-20", now)).toBe("Venció hace 2 días");
  });
  it("verificado", () => {
    expect(verifiedText(null)).toBe("Sin verificar");
  });
});

import { DEFAULT_SERVICE_LINES, groupSearchExamples, SEARCH_EXAMPLES, SEARCH_QUERY_MAX } from "./prospecting";

describe("ejemplos de búsqueda", () => {
  it("cada línea del colectivo tiene al menos un ejemplo y todos caben en la caja", () => {
    for (const line of DEFAULT_SERVICE_LINES) expect(SEARCH_EXAMPLES.some((e) => e.line_id === line.id)).toBe(true);
    for (const e of SEARCH_EXAMPLES) {
      expect(e.query.length).toBeGreaterThanOrEqual(10);
      expect(e.query.length).toBeLessThanOrEqual(SEARCH_QUERY_MAX);
    }
  });

  it("pone primero la línea del integrante según su rol", () => {
    expect(groupSearchExamples(DEFAULT_SERVICE_LINES, "SST y ambiental")[0].line.name).toBe("SST y ambiental");
    expect(groupSearchExamples(DEFAULT_SERVICE_LINES, "Mantenimiento y flotas")[0].line.id).toBe(3);
    expect(groupSearchExamples(DEFAULT_SERVICE_LINES, null)[0].line.id).toBe(1);
    expect(groupSearchExamples([], "x")).toHaveLength(6);
  });
});

describe("contacto de los candidatos de la búsqueda", () => {
  const { candidateChannel, candidateToAccountInput, hasContact } = jest.requireActual("./prospecting") as typeof import("./prospecting");
  const base = {
    index: 0, name: "Geoambiental S.A.S.", kind: "empresa" as const, country: "Colombia", city: "Cúcuta", region: "Norte de Santander",
    sector: null, website: null, email: null, phone: null, contact_url: null, source: "Otro", source_url: "https://corponor.gov.co/x",
    signal: "s", recent_award: null, offer: "o", service_line_id: 4, confidence: "alta" as const, duplicate: null, conflict_hint: null,
  };

  it("canal sugerido: correo > teléfono > formulario; proyectos abiertos sin canal", () => {
    expect(candidateChannel({ ...base, email: "info@geo.co", phone: "607 5828484" })).toBe("correo");
    expect(candidateChannel({ ...base, phone: "607 5828484" })).toBe("telefono");
    expect(candidateChannel({ ...base, contact_url: "https://geo.co/contacto" })).toBe("formulario");
    expect(candidateChannel(base)).toBeNull();
    expect(candidateChannel({ ...base, kind: "proyecto_abierto", email: "info@geo.co" })).toBeNull();
    expect(hasContact(base)).toBe(false);
  });

  it("al importar guarda correo, teléfono, canal y el formulario en notas", () => {
    const row = candidateToAccountInput({ ...base, email: "info@geo.co", phone: "607 5828484", contact_url: "https://geo.co/contacto" }, "m1");
    expect(row).toMatchObject({ email: "info@geo.co", phone: "607 5828484", channel: "correo", notes: "Formulario de contacto: https://geo.co/contacto" });
    const bare = candidateToAccountInput(base, "m1");
    for (const k of ["email", "phone", "channel", "notes"]) expect(bare).not.toHaveProperty(k);
  });
});
