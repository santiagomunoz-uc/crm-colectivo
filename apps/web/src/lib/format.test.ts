import {
  endOfToday,
  ensureUrl,
  followupState,
  formatBudgetUSD,
  formatCOP,
  formatDate,
  formatDateTime,
  formatHours,
  formatNumber,
  formatShortDate,
  formatUSD,
  initials,
  isPastDate,
  num,
  numOrNull,
  parseDate,
  startOfToday,
  timeAgo,
  toDateInput,
  todayISODate,
} from "./format";

// Intl usa espacios no separables (U+00A0 / U+202F); se normalizan para comparar.
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

describe("zona horaria de las pruebas", () => {
  it("corre en America/Bogota (UTC-5, sin horario de verano)", () => {
    expect(new Date("2026-06-01T12:00:00Z").getTimezoneOffset()).toBe(300);
    expect(new Date("2026-12-01T12:00:00Z").getTimezoneOffset()).toBe(300);
  });
});

describe("num / numOrNull", () => {
  it("normaliza numeric de Postgres", () => {
    expect(num(5)).toBe(5);
    expect(num("1234.5")).toBe(1234.5);
    expect(num(null)).toBe(0);
    expect(num(undefined)).toBe(0);
    expect(num("")).toBe(0);
    expect(num("abc")).toBe(0);
  });
  it("numOrNull conserva la ausencia de valor", () => {
    expect(numOrNull(null)).toBeNull();
    expect(numOrNull("")).toBeNull();
    expect(numOrNull("x")).toBeNull();
    expect(numOrNull("0")).toBe(0);
    expect(numOrNull(42)).toBe(42);
  });
});

describe("formatCOP", () => {
  it("usa es-CO, separador de miles con punto y sin decimales", () => {
    expect(plain(formatCOP(1234567))).toBe("$ 1.234.567");
    expect(plain(formatCOP("4500000.00"))).toBe("$ 4.500.000");
    expect(plain(formatCOP(42000))).toBe("$ 42.000");
  });
  it("redondea en lugar de mostrar centavos", () => {
    const out = plain(formatCOP(1234.6));
    expect(out).toBe("$ 1.235");
    expect(out).not.toMatch(/,\d/);
  });
  it("cero se muestra; null/undefined/'' muestran raya", () => {
    expect(plain(formatCOP(0))).toBe("$ 0");
    expect(formatCOP(null)).toBe("—");
    expect(formatCOP(undefined)).toBe("—");
    expect(formatCOP("")).toBe("—");
  });
  it("negativos (p. ej. neto con comisión mayor al monto)", () => {
    expect(plain(formatCOP(-50000))).toMatch(/-\s?\$ 50\.000/);
  });
});

describe("formatUSD / formatBudgetUSD", () => {
  it("muestra US$ en es-CO sin decimales", () => {
    expect(plain(formatUSD(1500))).toBe("US$ 1.500");
    expect(plain(formatUSD("250.75"))).toBe("US$ 251");
    expect(formatUSD(null)).toBe("—");
  });
  it("rango de presupuesto", () => {
    expect(plain(formatBudgetUSD(250, 500))).toBe("US$ 250 – US$ 500");
    expect(plain(formatBudgetUSD("3000", null))).toBe("US$ 3.000");
    expect(plain(formatBudgetUSD(null, 100))).toBe("US$ 100");
    expect(plain(formatBudgetUSD(100, 100))).toBe("US$ 100");
    expect(formatBudgetUSD(null, null)).toBe("—");
  });
});

describe("formatNumber / formatHours", () => {
  it("hasta 2 decimales con coma decimal", () => {
    expect(formatNumber(1234.567)).toBe("1.234,57");
    expect(formatHours("7.5")).toBe("7,5 h");
    expect(formatHours(null)).toBe("0 h");
  });
});

describe("parseDate y fechas en es-CO", () => {
  it("una fecha 'date' (YYYY-MM-DD) no se corre de día por la zona horaria", () => {
    const d = parseDate("2026-12-01")!;
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(1);
    expect(formatDate("2026-12-01")).toBe("1 de dic de 2026");
  });
  it("un timestamptz en UTC se muestra en hora de Bogotá", () => {
    // 2026-12-02 03:30Z = 1 dic 22:30 en Bogotá
    expect(formatShortDate("2026-12-02T03:30:00Z")).toBe("1 de dic");
    expect(plain(formatDateTime("2026-12-02T03:30:00Z"))).toBe("1 de dic de 2026, 10:30 p. m.");
  });
  it("valores vacíos o inválidos", () => {
    expect(parseDate(null)).toBeNull();
    expect(parseDate("")).toBeNull();
    expect(parseDate("no-es-fecha")).toBeNull();
    expect(formatDate(null)).toBe("—");
    expect(formatShortDate(undefined)).toBe("—");
    expect(formatDateTime("basura")).toBe("—");
  });
  it("toDateInput recorta a YYYY-MM-DD", () => {
    expect(toDateInput("2026-12-22T10:00:00Z")).toBe("2026-12-22");
    expect(toDateInput(null)).toBe("");
  });
});

describe("followupState / isPastDate alrededor de la medianoche (Bogotá)", () => {
  afterEach(() => jest.useRealTimers());

  function at(iso: string) {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(iso));
  }

  it("a las 00:00:30 del 22-dic, algo de las 23:59 del 21-dic ya está vencido", () => {
    at("2026-12-22T05:00:30Z"); // 22 dic 00:00:30 Bogotá
    expect(followupState("2026-12-22T04:59:00Z")).toBe("vencido"); // 21 dic 23:59
    expect(followupState("2026-12-22T05:00:00Z")).toBe("hoy"); // 22 dic 00:00
    expect(followupState("2026-12-23T04:59:59Z")).toBe("hoy"); // 22 dic 23:59:59
    expect(followupState("2026-12-23T05:00:00Z")).toBe("futuro"); // 23 dic 00:00
  });

  it("a las 23:59 del 22-dic, un seguimiento a las 00:30 UTC del 23 sigue siendo 'hoy' en Bogotá", () => {
    at("2026-12-23T04:59:00Z"); // 22 dic 23:59 Bogotá (ya es 23 dic en UTC)
    expect(followupState("2026-12-23T00:30:00Z")).toBe("hoy"); // 22 dic 19:30 Bogotá
    expect(followupState("2026-12-22")).toBe("hoy");
    expect(followupState("2026-12-21")).toBe("vencido");
    expect(followupState("2026-12-23")).toBe("futuro");
  });

  it("null cuando no hay seguimiento", () => {
    expect(followupState(null)).toBeNull();
    expect(followupState("")).toBeNull();
  });

  it("isPastDate: solo días anteriores a hoy", () => {
    at("2026-12-22T15:00:00Z");
    expect(isPastDate("2026-12-21")).toBe(true);
    expect(isPastDate("2026-12-22")).toBe(false);
    expect(isPastDate("2026-12-23")).toBe(false);
    expect(isPastDate(null)).toBe(false);
  });

  it("startOfToday / endOfToday / todayISODate usan el día local", () => {
    at("2026-12-23T03:00:00Z"); // 22 dic 22:00 Bogotá
    expect(todayISODate()).toBe("2026-12-22");
    expect(startOfToday().toISOString()).toBe("2026-12-22T05:00:00.000Z");
    expect(endOfToday().toISOString()).toBe("2026-12-23T04:59:59.999Z");
  });
});

describe("initials / ensureUrl", () => {
  it("initials", () => {
    expect(initials("Juan Pablo Rondón")).toBe("JP");
    expect(initials("  sara   ortegón ")).toBe("SO");
    expect(initials("")).toBe("");
  });
  it("ensureUrl", () => {
    expect(ensureUrl("ejemplo.com")).toBe("https://ejemplo.com");
    expect(ensureUrl("http://a.co")).toBe("http://a.co");
    expect(ensureUrl("HTTPS://A.CO")).toBe("HTTPS://A.CO");
    expect(ensureUrl(null)).toBeNull();
    expect(ensureUrl("")).toBeNull();
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-12-22T15:00:00Z");
  it("segundos, minutos, horas y días", () => {
    expect(timeAgo("2026-12-22T14:59:30Z", now)).toBe("hace menos de un minuto");
    expect(timeAgo("2026-12-22T14:48:00Z", now)).toBe("hace 12 min");
    expect(timeAgo("2026-12-22T12:30:00Z", now)).toBe("hace 2 h");
    expect(timeAgo("2026-12-21T14:00:00Z", now)).toBe("hace 1 día");
    expect(timeAgo("2026-12-19T15:00:00Z", now)).toBe("hace 3 días");
  });
  it("futuro cuenta como ahora; vacío o inválido → nunca", () => {
    expect(timeAgo("2026-12-22T15:05:00Z", now)).toBe("hace menos de un minuto");
    expect(timeAgo(null, now)).toBe("nunca");
    expect(timeAgo("no-fecha", now)).toBe("nunca");
  });
});
