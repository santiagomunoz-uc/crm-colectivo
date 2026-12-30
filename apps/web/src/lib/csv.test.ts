import {
  autoMap,
  detectDelimiter,
  guessField,
  parseChannel,
  parseCsv,
  parseKind,
  parseLooseNumber,
  parseTable,
  rowsToAccountInputs,
} from "./csv";

describe("detectDelimiter", () => {
  it("coma, punto y coma y tabulación", () => {
    expect(detectDelimiter("a,b,c\n1,2,3")).toBe(",");
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(detectDelimiter("a\tb\tc\n1\t2\t3")).toBe("\t");
  });
  it("ignora separadores dentro de comillas y mira solo la primera línea", () => {
    expect(detectDelimiter('"a,b,c";d\n1,2,3,4,5,6')).toBe(";");
  });
});

describe("parseCsv", () => {
  it("comillas con separadores, saltos de línea y comillas escapadas", () => {
    const text = 'nombre,nota\n"Talleres, S.A.S","Dijo ""hola""\nsegunda línea"\nB,c';
    expect(parseCsv(text)).toEqual([
      ["nombre", "nota"],
      ["Talleres, S.A.S", 'Dijo "hola"\nsegunda línea'],
      ["B", "c"],
    ]);
  });
  it("CRLF, CR y BOM", () => {
    expect(parseCsv("\uFEFFa;b\r\n1;2\r3;4\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });
  it("campos vacíos y último campo vacío", () => {
    expect(parseCsv("a,b,c\n1,,\n")).toEqual([
      ["a", "b", "c"],
      ["1", "", ""],
    ]);
  });
});

describe("parseTable", () => {
  it("encabezados, filas vacías fuera, filas cortas rellenadas y largas recortadas", () => {
    const t = parseTable("\uFEFFNombre\tPaís\tCiudad\r\nAndina\tColombia\r\n\r\nNorte\tChile\tSantiago\textra\r\n");
    expect(t.delimiter).toBe("\t");
    expect(t.headers).toEqual(["Nombre", "País", "Ciudad"]);
    expect(t.rows).toEqual([
      ["Andina", "Colombia", ""],
      ["Norte", "Chile", "Santiago"],
    ]);
  });
  it("texto vacío", () => {
    expect(parseTable("  \n ")).toEqual({ headers: [], rows: [], delimiter: "\t" });
  });
});

describe("mapeo de columnas", () => {
  it.each([
    ["Nombre", "name"],
    ["Razón social", "name"],
    ["Empresa", "name"],
    ["Company name", "name"],
    ["Proveedor adjudicado", "name"],
    ["País", "country"],
    ["Country", "country"],
    ["Ciudad", "city"],
    ["Sitio web", "website"],
    ["Website", "website"],
    ["Web", "website"],
    ["Correo", "email"],
    ["E-mail", "email"],
    ["Email de la empresa", "email"],
    ["Teléfono", "phone"],
    ["Phone", "phone"],
    ["Sector", "sector"],
    ["Actividad económica", "sector"],
    ["Contrato", "recent_award"],
    ["Award", "recent_award"],
    ["Objeto del contrato", "recent_award"],
    ["Enlace", "source_url"],
    ["URL", "source_url"],
    ["URL del proceso", "source_url"],
    ["URL plataforma", "platform_url"],
    ["Project URL", "platform_url"],
    ["Oferta", "offer"],
    ["Qué ofrecerle", "offer"],
    ["Presupuesto mín", "budget_min_usd"],
    ["Presupuesto mínimo", "budget_min_usd"],
    ["Presupuesto máx", "budget_max_usd"],
    ["Budget", "budget_max_usd"],
    ["Propuestas", "proposals_count"],
    ["Proposals", "proposals_count"],
    ["Canal", "channel"],
    ["Tipo", "kind"],
    ["Plataforma", "platform"],
    ["Responsable", "owner"],
    ["Línea", "service_line"],
    ["Notas", "notes"],
    ["Mes", "award_month"],
    ["Columna rara", ""],
  ])("%s → %s", (header, field) => {
    expect(guessField(header)).toBe(field);
  });

  it("autoMap no repite campos: la primera columna gana", () => {
    expect(autoMap(["Nombre", "Empresa", "País", "Otra"])).toEqual(["name", "", "country", ""]);
  });
});

describe("valores", () => {
  it("números sueltos", () => {
    expect(parseLooseNumber("1500")).toBe(1500);
    expect(parseLooseNumber("USD 1,500")).toBe(1500);
    expect(parseLooseNumber("1.500")).toBe(1500);
    expect(parseLooseNumber("$ 2.500,50")).toBe(2500.5);
    expect(parseLooseNumber("2,5")).toBe(2.5);
    expect(parseLooseNumber("1,234.75")).toBe(1234.75);
    expect(parseLooseNumber("abc")).toBeNull();
    expect(parseLooseNumber("")).toBeNull();
  });
  it("tipo y canal", () => {
    expect(parseKind("Proyecto abierto")).toBe("proyecto_abierto");
    expect(parseKind("empresa")).toBe("empresa");
    expect(parseKind("???")).toBeNull();
    expect(parseChannel("Email")).toBe("correo");
    expect(parseChannel("WhatsApp")).toBe("whatsapp");
    expect(parseChannel("telefono")).toBe("telefono");
    expect(parseChannel("paloma mensajera")).toBeNull();
  });

  it("rowsToAccountInputs convierte, omite vacíos e infiere el tipo", () => {
    const table = parseTable(
      [
        "Nombre;País;Presupuesto máx;Propuestas;URL plataforma;Canal;Responsable;Línea;Notas;Ignorada",
        "Rediseño de soporte;;500;12;https://workana.com/job/1;plataforma;sm;2;;x",
        "Andina SAS;Colombia;;;;Correo;Juan Pablo Rondón;Mantenimiento y flotas;Llamar lunes;y",
      ].join("\n"),
    );
    const mapping = autoMap(table.headers);
    expect(mapping[9]).toBe("");
    const rows = rowsToAccountInputs(table, mapping, {
      members: [
        { id: "m-jp", code: "JP", full_name: "Juan Pablo Rondón" },
        { id: "m-sm", code: "SM", full_name: "Santiago Muñoz" },
      ],
      lines: [{ id: 3, name: "Mantenimiento y flotas" }],
    });
    expect(rows[0]).toEqual({
      name: "Rediseño de soporte",
      budget_max_usd: 500,
      proposals_count: 12,
      platform_url: "https://workana.com/job/1",
      channel: "plataforma",
      owner_id: "m-sm",
      service_line_id: 2,
      kind: "proyecto_abierto",
    });
    expect(rows[1]).toEqual({
      name: "Andina SAS",
      country: "Colombia",
      channel: "correo",
      owner_id: "m-jp",
      service_line_id: 3,
      notes: "Llamar lunes",
      kind: "empresa",
    });
  });
});
