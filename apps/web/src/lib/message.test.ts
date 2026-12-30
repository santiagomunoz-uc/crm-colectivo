import { defaultStep, findPlaceholders, mailtoUrl, pendingPlaceholders, toTemplateLanguage, whatsappNumber, whatsappUrl, wordCount, wordLimit } from "./message";

describe("marcadores", () => {
  it("findPlaceholders: únicos, en orden, de varios textos", () => {
    expect(findPlaceholders("Hola [nombre], [empresa] y [nombre]", null, "Asunto [proyecto]")).toEqual(["[nombre]", "[empresa]", "[proyecto]"]);
    expect(findPlaceholders("sin nada", undefined)).toEqual([]);
  });

  it("pendingPlaceholders: los missing que siguen en el texto + otros marcadores", () => {
    expect(pendingPlaceholders(["[nombre]", "[cargo]"], "Hola [nombre], vi [proyecto]")).toEqual(["[nombre]", "[proyecto]"]);
    expect(pendingPlaceholders(["[nombre]"], "Hola Ana")).toEqual([]);
  });
});

describe("palabras", () => {
  it("wordCount y wordLimit", () => {
    expect(wordCount("  Hola,  Ana.\n¿Cómo va? ")).toBe(4);
    expect(wordCount("   ")).toBe(0);
    expect(wordLimit("whatsapp")).toBe(90);
    expect(wordLimit("linkedin")).toBe(90);
    expect(wordLimit("correo")).toBe(140);
    expect(wordLimit("formulario")).toBe(140);
  });
});

describe("defaultStep / idioma", () => {
  it("frio → primer contacto, contactado → seguimiento 1, seguimiento 1 → seguimiento 2", () => {
    expect(defaultStep("frio")).toBe("primer_contacto");
    expect(defaultStep("contactado")).toBe("seguimiento_1");
    expect(defaultStep("seguimiento_1")).toBe("seguimiento_2");
    expect(defaultStep("seguimiento_2")).toBe("seguimiento_2");
    expect(defaultStep("respondio")).toBe("primer_contacto");
  });

  it("toTemplateLanguage: es/en/de o español", () => {
    expect(toTemplateLanguage("de")).toBe("de");
    expect(toTemplateLanguage("pt")).toBe("es");
    expect(toTemplateLanguage(null)).toBe("es");
  });
});

describe("WhatsApp", () => {
  it.each([
    ["300 123 4567", "Colombia", "573001234567"],
    ["(601) 234-5678", "Colombia", "576012345678"],
    ["3001234567", null, "573001234567"],
    ["+57 300 123 4567", "Colombia", "573001234567"],
    ["0057 300 123 4567", "Colombia", "573001234567"],
    ["+1 (555) 123-4567", "Estados Unidos", "15551234567"],
    ["312 555 1234", "Estados Unidos", "3125551234"], // 10 dígitos pero no es Colombia: no se toca
    ["+49 30 1234567", "Alemania", "49301234567"],
  ])("%s (%s) → %s", (phone, country, expected) => {
    expect(whatsappNumber(phone, country)).toBe(expected);
  });

  it("vacío o muy corto → null; la URL codifica el texto", () => {
    expect(whatsappNumber(null)).toBeNull();
    expect(whatsappNumber("123")).toBeNull();
    expect(whatsappUrl(null, "x")).toBeNull();
    expect(whatsappUrl("3001234567", "Hola & adiós", "Colombia")).toBe("https://wa.me/573001234567?text=Hola%20%26%20adi%C3%B3s");
  });
});

describe("mailtoUrl", () => {
  it("con y sin destinatario/asunto", () => {
    expect(mailtoUrl("a@b.test", "Hola & más", "Cuerpo")).toBe("mailto:a@b.test?subject=Hola%20%26%20m%C3%A1s&body=Cuerpo");
    expect(mailtoUrl(null, null, "x y")).toBe("mailto:?body=x%20y");
  });
});
