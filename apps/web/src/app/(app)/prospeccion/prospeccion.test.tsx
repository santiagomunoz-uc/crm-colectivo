import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MEMBERS, SM, SO, account } from "@/test/fixtures";
import type { Batch, ImportResponse, ProspectingSummary } from "@/lib/types";

const nav = { pathname: "/prospeccion", search: "", replace: jest.fn(), push: jest.fn() };
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: jest.fn(), refresh: jest.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));
jest.mock("@/lib/supabase/client", () => ({
  getSupabaseBrowserClient: () => ({
    auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }) },
  }),
}));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return {
    ...actual,
    api: {
      members: jest.fn(),
      serviceLines: jest.fn(),
      prospectingSummary: jest.fn(),
      checkDuplicates: jest.fn(),
      createAccount: jest.fn(),
      importProspects: jest.fn(),
      importBatches: jest.fn(),
      undoBatch: jest.fn(),
      verifyAccount: jest.fn(),
    },
  };
});

import { toast } from "sonner";
import { api } from "@/lib/api";
import ProspeccionPage from "./page";
import { AgregarTab } from "./agregar-tab";
import { ImportarTab, translateError } from "./importar-tab";
import { ResumenTab } from "./resumen-tab";
import { parseProspeccionTab, serializeProspeccionTab } from "./params";

jest.setTimeout(20_000); // userEvent.type + debounce de 400 ms en jsdom lento

const mocked = api as unknown as Record<string, jest.Mock>;

const STALE = account({
  id: "open-1",
  name: "Automatizar banda transportadora",
  kind: "proyecto_abierto",
  status: "frio",
  platform: "Workana",
  platform_url: "workana.com/job/automatizar",
  budget_min_usd: "300",
  budget_max_usd: "600",
  verified_at: null,
});

function summary(over: Partial<ProspectingSummary> = {}): ProspectingSummary {
  return {
    deadline: "2027-01-29",
    goals: { ready_per_member: 13, ready_total: 50, weekly_new_contacts: 3 },
    members: [
      { member_id: SM.id, code: "SM", full_name: SM.full_name, color: SM.color, owned_cold: 15, ready: 9, added_week: 4, contacted_week: 2 },
      { member_id: SO.id, code: "SO", full_name: SO.full_name, color: SO.color, owned_cold: 10, ready: 13, added_week: 0, contacted_week: 3 },
    ],
    totals: { cold: 60, ready: 22, unassigned_cold: 7, conflicts: 2 },
    message_check: { window: 25, contacted: 12, conversations: 1, min_conversations: 3, alert: false },
    stale_open_projects: [STALE],
    missing: [
      { key: "oferta", count: 18 },
      { key: "decisor", count: 40 },
      { key: "linea", count: 0 },
    ],
    ...over,
  };
}

const BATCH: Batch = {
  id: "b-1",
  source: "SECOP II",
  file_name: "secop-dic.csv",
  row_count: 4,
  created_at: "2026-12-21T15:00:00Z",
  created_by: { code: "SM", full_name: SM.full_name },
  remaining: 4,
};

beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "queueMicrotask", "nextTick", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback", "performance", "hrtime"] });
  jest.setSystemTime(new Date("2026-12-22T15:00:00Z"));
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllMocks();
  nav.search = "";
  mocked.members.mockResolvedValue(MEMBERS);
  mocked.serviceLines.mockRejectedValue(new Error("sin red"));
  mocked.prospectingSummary.mockResolvedValue(summary());
  mocked.checkDuplicates.mockResolvedValue({ duplicates: [] });
  mocked.importBatches.mockResolvedValue([BATCH]);
});

describe("Prospección: pestañas en la URL", () => {
  it("parse/serialize: valores inválidos → resumen; resumen no escribe parámetro", () => {
    expect(parseProspeccionTab(new URLSearchParams("tab=importar"))).toBe("importar");
    expect(parseProspeccionTab(new URLSearchParams("tab=otra"))).toBe("resumen");
    expect(serializeProspeccionTab("resumen").toString()).toBe("");
    expect(serializeProspeccionTab("fuentes").toString()).toBe("tab=fuentes");
  });

  it("?tab=fuentes abre Fuentes y cambiar de pestaña escribe la URL", async () => {
    const user = userEvent.setup();
    nav.search = "tab=fuentes";
    render(<ProspeccionPage />);
    expect(screen.getByRole("tab", { name: "Fuentes" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Prospección" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Abrir SECOP II/ })).toHaveAttribute("href", "https://www.colombiacompra.gov.co/secop-ii");
    expect(screen.getByRole("link", { name: /Abrir TED/ })).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.getByText(/carrocerías chocan con el empleo de Juan Pablo/)).toBeInTheDocument();
    expect(screen.getByText("Guía comercial, no asesoría legal.")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Formulario o carta" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Agregar" }));
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/prospeccion?tab=agregar", { scroll: false }));
    await user.click(screen.getByRole("tab", { name: "Resumen" }));
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/prospeccion", { scroll: false }));
  });
});

describe("Resumen", () => {
  it("meta, integrantes, qué falta y proyectos por verificar (sin alerta)", async () => {
    const user = userEvent.setup();
    mocked.verifyAccount.mockResolvedValue({ ...STALE, verified_at: "2026-12-22T15:00:00Z" });
    render(<ResumenTab />);
    expect(await screen.findByText("Lista de 50 prospectos listos")).toBeInTheDocument();
    expect(screen.getByText("Faltan 38 días")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Prospectos listos del equipo" })).toHaveAttribute("aria-valuetext", "22 de 50");
    const sm = screen.getByRole("group", { name: SM.full_name });
    expect(within(sm).getByText("9 / 13")).toBeInTheDocument();
    expect(within(sm).getByText("2 / 3")).toBeInTheDocument();
    expect(within(sm).getByText("Agregados esta semana").nextSibling).toHaveTextContent("4");
    // sin alerta: progreso neutro
    expect(screen.getByText(/de 25 contactos medidos/)).toHaveTextContent("12 de 25 contactos medidos");
    expect(screen.queryByText(/cambia el mensaje o el tipo de cliente$/)).not.toBeInTheDocument();
    // qué falta: solo los que tienen pendientes, enlazados a la lista en frío
    const oferta = screen.getByRole("link", { name: /Sabemos qué ofrecerle/ });
    expect(oferta).toHaveAttribute("href", "/prospectos?status=frio");
    expect(oferta).toHaveTextContent("18");
    expect(screen.queryByText("Encaja con una línea")).not.toBeInTheDocument();
    // totales
    expect(screen.getByText("En frío sin responsable").closest("[data-slot=card]")).toHaveTextContent("7");
    expect(screen.getByText("Con conflicto de interés").closest("[data-slot=card]")).toHaveTextContent("2");
    // proyecto abierto por verificar
    const link = screen.getByRole("link", { name: /en la plataforma/ });
    expect(link).toHaveAttribute("href", "https://workana.com/job/automatizar");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText(/Workana · .* · Sin verificar/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Sigue abierto/ }));
    expect(mocked.verifyAccount).toHaveBeenCalledWith("open-1");
    await waitFor(() => expect(screen.queryByText(STALE.name)).not.toBeInTheDocument());
    expect(screen.getByText("Todos los proyectos abiertos están verificados.")).toBeInTheDocument();
  });

  it("alerta del mensaje cuando 25 contactos dejan menos de 3 conversaciones", async () => {
    mocked.prospectingSummary.mockResolvedValue(
      summary({ message_check: { window: 25, contacted: 25, conversations: 2, min_conversations: 3, alert: true } }),
    );
    render(<ResumenTab />);
    expect(await screen.findByText("25 contactos dejaron 2 conversaciones: cambia el mensaje o el tipo de cliente")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir a plantillas" })).toHaveAttribute("href", "/plantillas");
    expect(screen.queryByText(/contactos medidos/)).not.toBeInTheDocument();
  });

  it("error de carga → reintentar", async () => {
    mocked.prospectingSummary.mockRejectedValue(new Error("caída"));
    render(<ResumenTab />);
    expect(await screen.findByText("No se pudieron cargar los datos")).toBeInTheDocument();
  });
});

describe("Agregar", () => {
  it("avisa duplicados en vivo y exige «Guardar de todos modos»", async () => {
    const user = userEvent.setup();
    mocked.checkDuplicates.mockResolvedValue({
      duplicates: [{ id: "acc-1", name: "Metalmecánica Andina SAS", status: "frio", owner_code: "SO", reason: "nombre" }],
    });
    mocked.createAccount.mockResolvedValue(account({ id: "acc-9", name: "Andina S.A.S." }));
    render(<AgregarTab />);
    await user.selectOptions(screen.getByLabelText("Fuente"), "SECOP II");
    await user.type(screen.getByLabelText("Nombre *"), "Andina S.A.S.");
    await user.type(screen.getByLabelText("Sitio web"), "andina.test");
    await waitFor(() => expect(mocked.checkDuplicates).toHaveBeenLastCalledWith({ name: "Andina S.A.S.", website: "andina.test" }));
    // debounce: una sola llamada por ráfaga de tecleo, no una por letra
    expect(mocked.checkDuplicates.mock.calls.length).toBeLessThanOrEqual(3);
    const box = await screen.findByTestId("duplicates");
    expect(box).toHaveTextContent("Ya existe: Metalmecánica Andina SAS · En frío · responsable SO · por nombre");
    expect(within(box).getByRole("link", { name: "Metalmecánica Andina SAS" })).toHaveAttribute("href", "/prospectos/acc-1");

    await user.click(screen.getByRole("button", { name: /Guardar prospecto/ }));
    expect(mocked.createAccount).not.toHaveBeenCalled();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Ya hay una cuenta parecida.");
    await user.click(within(alert).getByRole("button", { name: "Guardar de todos modos" }));
    await waitFor(() => expect(mocked.createAccount).toHaveBeenCalledTimes(1));
    expect(mocked.createAccount.mock.calls[0][0]).toMatchObject({
      name: "Andina S.A.S.",
      kind: "empresa",
      source: "SECOP II",
      website: "andina.test",
      conflict: false,
    });
    expect(toast.success).toHaveBeenCalledWith("Andina S.A.S. agregado a prospectos");
    expect(screen.getByRole("link", { name: "Andina S.A.S." })).toHaveAttribute("href", "/prospectos/acc-9");
    // se limpia, pero conserva la fuente
    expect(screen.getByLabelText("Nombre *")).toHaveValue("");
    expect(screen.getByLabelText("Sitio web")).toHaveValue("");
    expect(screen.getByLabelText("Fuente")).toHaveValue("SECOP II");
  });

  it("sin duplicados guarda directo; nombre vacío muestra error junto al campo", async () => {
    const user = userEvent.setup();
    mocked.createAccount.mockResolvedValue(account({ id: "acc-10", name: "Flota Norte" }));
    render(<AgregarTab />);
    await user.click(screen.getByRole("button", { name: /Guardar prospecto/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Escribe el nombre");
    expect(screen.getByLabelText("Nombre *")).toHaveAttribute("aria-invalid", "true");
    await user.type(screen.getByLabelText("Nombre *"), "Flota Norte");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("País"), "Alemania");
    expect(screen.getByTestId("outreach-rule")).toHaveTextContent("Formulario o carta");
    await user.click(screen.getByRole("checkbox", { name: /Conflicto de interés/ }));
    await user.type(screen.getByLabelText("Motivo del conflicto"), "Cliente del empleador");
    await user.click(screen.getByRole("button", { name: /Guardar prospecto/ }));
    await waitFor(() => expect(mocked.createAccount).toHaveBeenCalledTimes(1));
    expect(mocked.createAccount.mock.calls[0][0]).toMatchObject({
      name: "Flota Norte",
      country: "Alemania",
      conflict: true,
      conflict_note: "Cliente del empleador",
    });
  });

  it("fuente Workana convierte en proyecto abierto y revisa la URL de la plataforma", async () => {
    const user = userEvent.setup();
    mocked.createAccount.mockResolvedValue(account({ id: "acc-11", name: "Bot" }));
    render(<AgregarTab />);
    await user.selectOptions(screen.getByLabelText("Fuente"), "Workana");
    expect(screen.getByLabelText("Tipo")).toHaveValue("proyecto_abierto");
    await user.type(screen.getByLabelText("Nombre *"), "Bot");
    await user.type(screen.getByLabelText("URL en la plataforma"), "https://workana.com/job/bot");
    await waitFor(() =>
      expect(mocked.checkDuplicates).toHaveBeenLastCalledWith({ name: "Bot", platform_url: "https://workana.com/job/bot" }),
    );
    await user.click(screen.getByRole("button", { name: /Guardar prospecto/ }));
    await waitFor(() => expect(mocked.createAccount).toHaveBeenCalled());
    expect(mocked.createAccount.mock.calls[0][0]).toMatchObject({ kind: "proyecto_abierto", platform: "Workana", platform_url: "https://workana.com/job/bot" });
  });
});

describe("Importar", () => {
  const CSV = "Razón social;País;Sitio web;Contrato\nAndina SAS;Colombia;andina.test;Planta\nAndina SAS;Colombia;;\n;Chile;;\n";
  const DRY: ImportResponse = {
    batch_id: null,
    created: 0,
    skipped: 0,
    rows: [
      { index: 0, result: "nuevo", errors: [] },
      { index: 1, result: "duplicado", errors: [], duplicate: { id: "acc-1", name: "Andina SAS", reason: "nombre" } },
      { index: 2, result: "invalido", errors: ["name: es obligatorio"] },
    ],
  };

  it("pegar → mapear → revisar (dry_run) → importar; luego deshacer el lote", async () => {
    const user = userEvent.setup();
    mocked.importProspects.mockImplementation(async (body: { dry_run: boolean }) =>
      body.dry_run ? DRY : { ...DRY, batch_id: "b-2", created: 1, skipped: 2 },
    );
    mocked.undoBatch.mockResolvedValue({ deleted: 3, kept: 1 });
    render(<ImportarTab />);
    fireEvent.change(screen.getByLabelText("Tabla (CSV o TSV)"), { target: { value: CSV } });
    expect(screen.getByText(/3 filas · 4 columnas · separador punto y coma/)).toBeInTheDocument();
    // mapeo automático
    expect(screen.getByLabelText("Dato para la columna Razón social")).toHaveValue("name");
    expect(screen.getByLabelText("Dato para la columna Contrato")).toHaveValue("recent_award");
    // revisar sin fuente → error junto al campo
    await user.click(screen.getByRole("button", { name: "Revisar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Elige de dónde salen");
    expect(mocked.importProspects).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText("Fuente *"), "SECOP II");
    await user.type(screen.getByLabelText("Nombre del archivo o lote"), "secop.csv");
    // ignorar la columna del sitio web
    await user.selectOptions(screen.getByLabelText("Dato para la columna Sitio web"), "");
    await user.click(screen.getByRole("button", { name: "Revisar" }));
    await waitFor(() => expect(mocked.importProspects).toHaveBeenCalledTimes(1));
    expect(mocked.importProspects.mock.calls[0][0]).toEqual({
      source: "SECOP II",
      file_name: "secop.csv",
      dry_run: true,
      rows: [
        { name: "Andina SAS", country: "Colombia", recent_award: "Planta", kind: "empresa" },
        { name: "Andina SAS", country: "Colombia", kind: "empresa" },
        { country: "Chile", kind: "empresa" },
      ],
    });
    expect(await screen.findByText("1 nuevo · 1 duplicado · 1 inválido")).toBeInTheDocument();
    const table = screen.getByRole("columnheader", { name: "Resultado" }).closest("table")!;
    expect(within(table).getByText("Nuevo")).toBeInTheDocument();
    expect(within(table).getByText("Duplicado")).toBeInTheDocument();
    expect(within(table).getByText("Inválido")).toBeInTheDocument();
    expect(within(table).getByText("Nombre: es obligatorio")).toBeInTheDocument();
    expect(within(table).getByRole("link", { name: "Andina SAS" })).toHaveAttribute("href", "/prospectos/acc-1");

    await user.click(screen.getByRole("button", { name: "Importar 1 nuevo" }));
    await waitFor(() => expect(mocked.importProspects).toHaveBeenCalledTimes(2));
    expect(mocked.importProspects.mock.calls[1][0]).toMatchObject({ dry_run: false, source: "SECOP II" });
    expect(toast.success).toHaveBeenCalledWith("1 prospecto creado · 2 omitidos");
    expect(await screen.findByText(/Importados 1, omitidos 2/)).toBeInTheDocument();
    expect(screen.getByLabelText("Tabla (CSV o TSV)")).toHaveValue("");
    await waitFor(() => expect(mocked.importBatches).toHaveBeenCalledTimes(2));

    // Deshacer con confirmación
    await user.click(screen.getByRole("button", { name: "Deshacer lote SECOP II secop-dic.csv" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("siguen «En frío» y sin actividades");
    expect(mocked.undoBatch).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Deshacer lote" }));
    await waitFor(() => expect(mocked.undoBatch).toHaveBeenCalledWith("b-1"));
    expect(await screen.findByText("Lote “secop-dic.csv” deshecho: 3 borradas, 1 conservada (ya tenían trabajo).")).toBeInTheDocument();
  });

  it("más de 500 filas y sin columna de nombre muestran errores claros", async () => {
    render(<ImportarTab />);
    const big = ["Nombre", ...Array.from({ length: 501 }, (_, i) => `Empresa ${i}`)].join("\n");
    fireEvent.change(screen.getByLabelText("Tabla (CSV o TSV)"), { target: { value: big } });
    expect(screen.getByRole("alert")).toHaveTextContent("El archivo tiene 501 filas; el máximo es 500 por lote.");
    expect(screen.queryByRole("button", { name: "Revisar" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Tabla (CSV o TSV)"), { target: { value: "Columna rara,Otra\nx,y" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Asigna una columna a «Nombre»");
    expect(screen.getByRole("button", { name: "Revisar" })).toBeDisabled();
  });

  it("lee un archivo subido", async () => {
    const user = userEvent.setup();
    render(<ImportarTab />);
    const file = new File(["Name,Country\nNorth Ltd,UK\n"], "ted.csv", { type: "text/csv" });
    await user.upload(screen.getByLabelText("O sube un archivo (.csv, .tsv, .txt)"), file);
    await waitFor(() => expect(screen.getByLabelText("Tabla (CSV o TSV)")).toHaveValue("Name,Country\nNorth Ltd,UK\n"));
    expect(screen.getByLabelText("Nombre del archivo o lote")).toHaveValue("ted.csv");
    expect(screen.getByLabelText("Dato para la columna Country")).toHaveValue("country");
  });
});

describe("Importar: detalles de la API", () => {
  it("traduce claves de campo en errores", () => {
    expect(translateError("name: es obligatorio")).toBe("Nombre: es obligatorio");
    expect(translateError("budget_max_usd: debe ser un número")).toBe("Presupuesto máx.: debe ser un número");
    expect(translateError("Otro error")).toBe("Otro error");
  });

  it("duplicado dentro del archivo (id null) muestra la fila sin enlace", async () => {
    const user = userEvent.setup();
    mocked.importProspects.mockResolvedValue({
      batch_id: null,
      created: 1,
      skipped: 1,
      rows: [
        { index: 0, result: "nuevo", errors: [] },
        { index: 1, result: "duplicado", errors: [], duplicate: { id: null, name: "Andina SAS", reason: "nombre", index: 0 } },
      ],
    });
    render(<ImportarTab />);
    fireEvent.change(screen.getByLabelText("Tabla (CSV o TSV)"), { target: { value: "Nombre\nAndina SAS\nAndina S.A.S." } });
    await user.selectOptions(screen.getByLabelText("Fuente *"), "TED");
    await user.click(screen.getByRole("button", { name: "Revisar" }));
    expect(await screen.findByText("Repetida en la fila 1 · por nombre")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Andina SAS" })).not.toBeInTheDocument();
  });
});
