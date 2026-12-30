import { OUTREACH_DISCLAIMER, OUTREACH_RULES, normalizeCountry, ruleForCountry } from "./outreach-rules";

describe("ruleForCountry", () => {
  it.each([
    ["Colombia", "colombia"],
    ["colombia ", "colombia"],
    ["México", "latam"],
    ["Mexico", "latam"],
    ["Chile", "latam"],
    ["Perú", "latam"],
    ["Brazil", "latam"],
    ["Alemania", "alemania"],
    ["Germany", "alemania"],
    ["España", "espana"],
    ["Spain", "espana"],
    ["Países Bajos", "europa_correo"],
    ["Netherlands", "europa_correo"],
    ["Holanda", "europa_correo"],
    ["Irlanda", "europa_correo"],
    ["Portugal", "europa_correo"],
    ["Reino Unido", "europa_correo"],
    ["United Kingdom", "europa_correo"],
    ["UK", "europa_correo"],
    ["Estados Unidos", "eeuu"],
    ["EE. UU.", "eeuu"],
    ["EEUU", "eeuu"],
    ["USA", "eeuu"],
    ["United States", "eeuu"],
  ])("%s → %s", (country, id) => {
    expect(ruleForCountry(country)?.id).toBe(id);
  });

  it("desconocido o vacío → null", () => {
    expect(ruleForCountry("Japón")).toBeNull();
    expect(ruleForCountry("Francia")).toBeNull();
    expect(ruleForCountry("")).toBeNull();
    expect(ruleForCountry("   ")).toBeNull();
    expect(ruleForCountry(null)).toBeNull();
    expect(ruleForCountry(undefined)).toBeNull();
  });

  it("textos del contrato", () => {
    expect(OUTREACH_DISCLAIMER).toBe("Guía comercial, no asesoría legal");
    expect(OUTREACH_RULES).toHaveLength(6);
    expect(ruleForCountry("Alemania")).toMatchObject({ how: "Formulario o carta", care: "Correo sin permiso previo restringido" });
    expect(ruleForCountry("Estados Unidos")?.care).toBe("Identificarse, dirección postal y baja");
    expect(ruleForCountry("Colombia")?.how).toBe("Teléfono, WhatsApp o correo de la empresa, uno por uno");
  });

  it("normaliza tildes y puntuación", () => {
    expect(normalizeCountry("  Países   Bajos. ")).toBe("paises bajos");
  });
});
