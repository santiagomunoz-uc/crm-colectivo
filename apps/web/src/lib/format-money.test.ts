import { moneyInput, parseDecimal, parseMoney } from "./format";

describe("parseMoney (separadores es-CO)", () => {
  it.each([
    ["1.500.000", 1500000],
    ["42.000", 42000],
    ["42000", 42000],
    ["$ 1.500.000", 1500000],
    ["1.500.000 COP", 1500000],
    ["1.500.000,50", 1500000.5],
    [" 250 ", 250],
    ["0", 0],
  ])("%s → %d", (input, expected) => {
    expect(parseMoney(input)).toBe(expected);
  });

  it.each(["", "   ", "abc", "1,2,3", "12a", ".", "$"])("%j → null", (input) => {
    expect(parseMoney(input)).toBeNull();
  });

  it("acepta números y null", () => {
    expect(parseMoney(42000)).toBe(42000);
    expect(parseMoney(null)).toBeNull();
    expect(parseMoney(undefined)).toBeNull();
    expect(parseMoney(Number.NaN)).toBeNull();
  });

  it("es inverso de moneyInput", () => {
    for (const v of [0, 42000, 1500000, 1234567.5]) expect(parseMoney(moneyInput(v))).toBe(v);
    expect(moneyInput("42000.00")).toBe("42.000");
    expect(moneyInput(null)).toBe("");
  });
});

describe("parseDecimal (horas)", () => {
  it.each([
    ["2,5", 2.5],
    ["2.5", 2.5],
    ["3", 3],
    ["0,25", 0.25],
    ["40.00", 40],
    ["1.000,5", 1000.5],
  ])("%s → %d", (input, expected) => {
    expect(parseDecimal(input)).toBe(expected);
  });

  it.each(["", "dos", "2,5h", "1,2,3"])("%j → null", (input) => {
    expect(parseDecimal(input)).toBeNull();
  });
});
