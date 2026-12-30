import {
  FILL_COLOR,
  LEAD_STATUS_COLOR,
  LEAD_STATUS_TEXT_COLOR,
  MEMBER_COLOR_FALLBACK,
  PROJECT_STATUS_COLOR,
  PROJECT_STATUS_TEXT_COLOR,
  SERVICE_LINE_FALLBACK,
  TEXT_COLOR,
  TINT_ALPHA,
  contrastRatio,
  fillColorFor,
  mixHex,
  textColorFor,
} from "./labels";

const WHITE = "#FFFFFF";
const PAGE = "#F5F6F8"; // --background
const NAVY = "#1C2A42";
// Columna Kanban: bg-muted/60 (oklch 0.97 ≈ #F5F5F5) sobre la página
const KANBAN = mixHex("#F5F5F5", 0.6, PAGE);
const BACKGROUNDS = { blanco: WHITE, página: PAGE, kanban: KANBAN };

const bases = [
  ...Object.values(LEAD_STATUS_COLOR),
  ...Object.values(PROJECT_STATUS_COLOR),
  ...SERVICE_LINE_FALLBACK.map((l) => l.color),
  ...Object.values(MEMBER_COLOR_FALLBACK),
  "#8A8F99",
];

describe("contraste WCAG", () => {
  it("calcula ratios de referencia", () => {
    expect(contrastRatio("#000000", WHITE)).toBeCloseTo(21, 5);
    expect(contrastRatio(WHITE, WHITE)).toBeCloseTo(1, 5);
    // Las reglas de marca de MASTER.md
    expect(contrastRatio(WHITE, "#E8793A")).toBeLessThan(3); // prohibido
    expect(contrastRatio(NAVY, "#E8793A")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(WHITE, "#B4531F")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#B4531F", WHITE)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(WHITE, "#9C4719")).toBeGreaterThanOrEqual(4.5); // brand-strong-hover
  });

  it.each(Array.from(new Set(bases)))("texto de badge/chip para %s ≥ 4.5:1 sobre su tinte", (base) => {
    const text = textColorFor(base);
    for (const bg of Object.values(BACKGROUNDS)) {
      expect(contrastRatio(text, mixHex(base, TINT_ALPHA, bg))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(Array.from(new Set(bases)))("relleno para texto blanco de %s ≥ 4.5:1", (base) => {
    expect(contrastRatio(WHITE, fillColorFor(base))).toBeGreaterThanOrEqual(4.5);
  });

  it("todos los valores de los mapas cumplen", () => {
    for (const [base, text] of Object.entries(TEXT_COLOR))
      expect(contrastRatio(text, mixHex(base, TINT_ALPHA, PAGE))).toBeGreaterThanOrEqual(4.5);
    for (const fill of Object.values(FILL_COLOR)) expect(contrastRatio(WHITE, fill)).toBeGreaterThanOrEqual(4.5);
  });

  it("mapas derivados por estado y valores sugeridos", () => {
    expect(LEAD_STATUS_TEXT_COLOR.respondio).toBe("#9E5227");
    expect(LEAD_STATUS_TEXT_COLOR.ganado).toBe("#407130");
    expect(PROJECT_STATUS_TEXT_COLOR.cancelado).toBe("#63676E");
    expect(fillColorFor("#E8793A")).toBe("#B4531F");
    expect(fillColorFor(MEMBER_COLOR_FALLBACK.MO)).toBe("#407130");
    expect(fillColorFor(null)).toBe("#63676E");
  });

  it("colores desconocidos se oscurecen hasta cumplir", () => {
    const light = "#F2C94C";
    expect(contrastRatio(WHITE, fillColorFor(light))).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(textColorFor(light), mixHex(light, TINT_ALPHA, PAGE))).toBeGreaterThanOrEqual(4.5);
  });

  it("muted-foreground oklch(0.5) (#636363) ≥ 4.5:1 sobre página, muted y Kanban", () => {
    for (const bg of [WHITE, PAGE, "#F5F5F5", KANBAN]) expect(contrastRatio("#636363", bg)).toBeGreaterThanOrEqual(4.5);
  });

  it("chip onDark: navy sobre blanco/90 encima de navy", () => {
    expect(contrastRatio(NAVY, mixHex(WHITE, 0.9, NAVY))).toBeGreaterThanOrEqual(4.5);
  });
});
