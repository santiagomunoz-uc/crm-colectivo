import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MEMBERS, SM, SO } from "@/test/fixtures";
import type { ImportResponse, ProspectCandidate, ProspectSearchResponse } from "@/lib/types";

const nav = { pathname: "/prospeccion", search: "", replace: jest.fn(), push: jest.fn() };
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: jest.fn(), refresh: jest.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));
jest.mock("@/lib/supabase/client", () => ({
  getSupabaseBrowserClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-sm", email: "sm@test" } } }), getSession: async () => ({ data: { session: null } }) },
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
      importProspects: jest.fn(),
      importBatches: jest.fn(),
      searchProspects: jest.fn(),
      searchQuota: jest.fn(),
      aiEngine: jest.fn(),
    },
  };
});

import { toast } from "sonner";
import { AiJobError, api, ApiError } from "@/lib/api";
import { candidateToAccountInput } from "@/lib/prospecting";
import ProspeccionPage from "./page";
import { BuscarTab, SEARCHING_TEXT } from "./buscar-tab";
import { parseProspeccionTab } from "./params";

jest.setTimeout(20_000);

const mocked = api as unknown as Record<string, jest.Mock>;
// SM es el integrante autenticado
const TEAM = MEMBERS.map((m) => (m.id === SM.id ? { ...m, auth_user_id: "user-sm" } : m));

function cand(over: Partial<ProspectCandidate> = {}): ProspectCandidate {
  return {
    index: 0,
    name: "Transportes Sabana SAS",
    kind: "empresa",
    country: "Colombia",
    city: "Bogotá",
    region: "Colombia",
    sector: "Transporte de carga",
    website: "transsabana.test",
    email: "info@transsabana.test",
    phone: "+57 601 555 1234",
    contact_url: null,
    source: "SECOP II",
    source_url: "https://community.secop.gov.co/proceso/123",
    signal: "Ganó un contrato de transporte con el IDU este mes",
    recent_award: "Contrato IDU-123 transporte",
    offer: "Plan de mantenimiento preventivo de la flota",
    service_line_id: 3,
    confidence: "alta",
    duplicate: null,
    conflict_hint: null,
    ...over,
  };
}

const CANDIDATES: ProspectCandidate[] = [
  cand(),
  cand({
    index: 1,
    name: "Diseño de soporte en SolidWorks",
    kind: "proyecto_abierto",
    country: "México",
    city: null,
    region: "Latinoamérica",
    sector: null,
    website: null,
    source: "Workana",
    source_url: "https://www.workana.com/job/soporte-solidworks",
    signal: "Proyecto abierto publicado hace 2 días",
    recent_award: null,
    offer: "Modelado y planos del soporte",
    service_line_id: 1,
    confidence: "media",
  }),
  cand({ index: 2, name: "Metalmecánica Andina SAS", confidence: "baja", duplicate: { id: "acc-1", name: "Metalmecánica Andina SAS", reason: "nombre" } }),
  cand({ index: 3, name: "Carrocerías del Norte", confidence: "media", conflict_hint: "Carrocerías: choca con el empleo de Juan Pablo" }),
];

function response(over: Partial<ProspectSearchResponse> = {}): ProspectSearchResponse {
  return { query: "Transportadoras en Bogotá", model: "claude-opus-5-5", searches_used: 4, remaining_today: 2, candidates: CANDIDATES, ...over };
}

beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "queueMicrotask", "nextTick", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback", "performance", "hrtime"] });
  jest.setSystemTime(new Date("2026-12-22T15:00:00Z"));
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllMocks();
  nav.search = "";
  mocked.members.mockResolvedValue(TEAM);
  mocked.serviceLines.mockRejectedValue(new Error("sin red"));
  mocked.prospectingSummary.mockRejectedValue(new Error("no aplica"));
  mocked.importBatches.mockResolvedValue([]);
  mocked.searchQuota.mockResolvedValue({ limit: 5, used: 2, remaining_today: 3 });
});

const queryBox = () => screen.getByLabelText("¿Qué tipo de cliente buscas?");
const submit = () => screen.getByRole("button", { name: /Buscar en internet/ });

describe("Buscar: pestaña y formulario", () => {
  it("?tab=buscar abre la pestaña (segunda, después de Resumen)", async () => {
    expect(parseProspeccionTab(new URLSearchParams("tab=buscar"))).toBe("buscar");
    nav.search = "tab=buscar";
    render(<ProspeccionPage />);
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["Resumen", "Buscar", "Agregar", "Importar", "Fuentes"]);
    expect(screen.getByRole("tab", { name: "Buscar" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("Te quedan 3 de 5 búsquedas hoy")).toBeInTheDocument();
  });

  it("muestra el cupo y el aviso de fuentes públicas", async () => {
    render(<BuscarTab />);
    expect(await screen.findByText("Te quedan 3 de 5 búsquedas hoy")).toBeInTheDocument();
    expect(
      screen.getByText("Busca solo empresas y oportunidades públicas; cada resultado trae el enlace donde se encontró. Revisa antes de importar."),
    ).toBeInTheDocument();
    expect(submit()).toBeEnabled();
  });

  it("sin búsquedas restantes deshabilita el botón y explica por qué", async () => {
    mocked.searchQuota.mockResolvedValue({ limit: 5, used: 5, remaining_today: 0 });
    render(<BuscarTab />);
    expect(await screen.findByText("Te quedan 0 de 5 búsquedas hoy")).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    expect(submit()).toHaveAccessibleDescription(/Ya usaste las 5 búsquedas de hoy/);
    expect(screen.getByRole("link", { name: "Fuentes" })).toHaveAttribute("href", "/prospeccion?tab=fuentes");
  });

  it("un ejemplo llena la caja; menos de 10 caracteres no busca", async () => {
    const user = userEvent.setup();
    render(<BuscarTab />);
    expect(screen.getByRole("group", { name: "Ejemplos de SST y ambiental" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Proyectos abiertos de SolidWorks, Inventor o planos de fabricación publicados esta semana en Workana o Freelancer.com" }));
    expect(queryBox()).toHaveValue("Proyectos abiertos de SolidWorks, Inventor o planos de fabricación publicados esta semana en Workana o Freelancer.com");
    expect(screen.getByText("117/300")).toBeInTheDocument();

    await user.clear(queryBox());
    await user.type(queryBox(), "CNC");
    await user.click(submit());
    expect(mocked.searchProspects).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Escribe al menos 10 caracteres");
    expect(queryBox()).toHaveAttribute("aria-invalid", "true");
  });
});

describe("Buscar: resultados", () => {
  it("busca con los filtros y muestra candidatos con evidencia; duplicados y conflictos sin marcar", async () => {
    const user = userEvent.setup();
    mocked.searchProspects.mockResolvedValue(response());
    mocked.searchQuota.mockResolvedValueOnce({ limit: 5, used: 2, remaining_today: 3 }).mockResolvedValue({ limit: 5, used: 3, remaining_today: 2 });
    render(<BuscarTab />);
    await screen.findByText("Te quedan 3 de 5 búsquedas hoy");
    await user.click(screen.getByRole("button", { name: "Transportadoras de carga y pasajeros en Bogotá que ganaron contratos en SECOP este mes y necesitan mantenimiento de flota" }));
    await user.selectOptions(screen.getByLabelText("Región"), "Colombia");
    await user.selectOptions(screen.getByLabelText("Tipo"), "empresa");
    await user.selectOptions(screen.getByLabelText("Cantidad"), "12");
    await user.click(submit());
    await waitFor(() => expect(mocked.searchProspects).toHaveBeenCalledTimes(1));
    const [body, signal] = mocked.searchProspects.mock.calls[0];
    expect(body).toEqual({
      query: "Transportadoras de carga y pasajeros en Bogotá que ganaron contratos en SECOP este mes y necesitan mantenimiento de flota",
      region: "Colombia",
      kind: "empresa",
      service_line_id: 3,
      max_results: 12,
    });
    expect(signal).toBeInstanceOf(AbortSignal);

    expect(await screen.findByText("4 prospectos encontrados")).toBeInTheDocument();
    // cupo actualizado con la respuesta y recargado
    expect(screen.getByText("Te quedan 2 de 5 búsquedas hoy")).toBeInTheDocument();
    await waitFor(() => expect(mocked.searchQuota).toHaveBeenCalledTimes(2));

    const cards = screen.getAllByTestId("candidate");
    expect(cards).toHaveLength(4);
    const first = within(cards[0]);
    expect(first.getByRole("link", { name: "Transportes Sabana SAS (sitio web, pestaña nueva)" })).toHaveAttribute("href", "https://transsabana.test");
    const evidence = first.getByRole("link", { name: /Ver evidencia de Transportes Sabana SAS en SECOP II/ });
    expect(evidence).toHaveAttribute("href", "https://community.secop.gov.co/proceso/123");
    expect(evidence).toHaveAttribute("target", "_blank");
    expect(evidence).toHaveAttribute("rel", "noopener noreferrer");
    expect(first.getByText("Confianza alta")).toBeInTheDocument();
    expect(first.getByText(/Ganó un contrato de transporte con el IDU/)).toBeInTheDocument();
    expect(first.getByText("Plan de mantenimiento preventivo de la flota")).toBeInTheDocument();
    expect(first.getByRole("link", { name: /info@transsabana\.test/ })).toHaveAttribute("href", "mailto:info@transsabana.test");
    expect(first.getByRole("link", { name: /\+57 601 555 1234/ })).toHaveAttribute("href", "tel:+576015551234");
    expect(first.queryByText(/Sin contacto/)).not.toBeInTheDocument();
    expect(within(cards[1]).getByText("Proyecto abierto")).toBeInTheDocument();
    expect(within(cards[1]).getByText("Confianza media")).toBeInTheDocument();

    // marcados por defecto: los limpios
    expect(screen.getByRole("checkbox", { name: "Incluir Transportes Sabana SAS" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Incluir Diseño de soporte en SolidWorks" })).toBeChecked();
    // duplicado: sin marcar, deshabilitado, con enlace a la ficha
    const dup = screen.getByRole("checkbox", { name: "Incluir Metalmecánica Andina SAS" });
    expect(dup).not.toBeChecked();
    expect(dup).toHaveAttribute("aria-disabled", "true");
    expect(within(cards[2]).getByText(/Ya existe:/)).toBeInTheDocument();
    expect(within(cards[2]).getByRole("link", { name: "Metalmecánica Andina SAS" })).toHaveAttribute("href", "/prospectos/acc-1");
    // conflicto: aviso y sin marcar (pero se puede marcar)
    const conflict = screen.getByRole("checkbox", { name: "Incluir Carrocerías del Norte" });
    expect(conflict).not.toBeChecked();
    expect(conflict).not.toHaveAttribute("aria-disabled", "true");
    expect(within(cards[3]).getByText(/Posible conflicto de interés: Carrocerías: choca con el empleo de Juan Pablo/)).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Revisar e importar (2)" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Quitar selección" }));
    expect(screen.getByRole("button", { name: "Revisar e importar (0)" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Seleccionar todos los válidos" }));
    expect(screen.getByRole("button", { name: "Revisar e importar (2)" })).toBeEnabled();
  });

  it("sin candidatos → estado vacío que sugiere algo más específico", async () => {
    const user = userEvent.setup();
    mocked.searchProspects.mockResolvedValue(response({ candidates: [] }));
    render(<BuscarTab />);
    fireEvent.change(queryBox(), { target: { value: "Empresas raras en ningún lado" } });
    await user.click(submit());
    expect(await screen.findByText("No encontramos prospectos con esa búsqueda")).toBeInTheDocument();
    expect(screen.getByText(/Prueba algo más específico/)).toBeInTheDocument();
  });
});

describe("Buscar: importar", () => {
  const DRY: ImportResponse = {
    batch_id: null,
    created: 0,
    skipped: 0,
    rows: [
      { index: 0, result: "nuevo", errors: [] },
      { index: 1, result: "nuevo", errors: [] },
      { index: 2, result: "duplicado", errors: [], duplicate: { id: "acc-7", name: "Carrocerías Norte SAS", reason: "dominio" } },
    ],
  };

  it("revisar (dry_run) → importar con fuente «Búsqueda IA», responsable y platform_url", async () => {
    const user = userEvent.setup();
    const batchesChanged = jest.fn();
    window.addEventListener("crm:prospecting-batches-changed", batchesChanged);
    mocked.searchProspects.mockResolvedValue(response());
    mocked.importProspects.mockImplementation(async (b: { dry_run: boolean }) => (b.dry_run ? DRY : { ...DRY, batch_id: "b-9", created: 2, skipped: 1 }));
    render(<BuscarTab />);
    fireEvent.change(queryBox(), { target: { value: "Transportadoras en Bogotá" } });
    await user.click(submit());
    await screen.findByText("4 prospectos encontrados");
    // responsable por defecto = integrante actual (SM); se cambia a SO
    await waitFor(() => expect(screen.getByLabelText("Responsable de los seleccionados")).toHaveValue(SM.id));
    await user.selectOptions(screen.getByLabelText("Responsable de los seleccionados"), SO.id);
    // incluir el de conflicto a propósito
    await user.click(screen.getByRole("checkbox", { name: "Incluir Carrocerías del Norte" }));
    await user.click(screen.getByRole("button", { name: "Revisar e importar (3)" }));

    await waitFor(() => expect(mocked.importProspects).toHaveBeenCalledTimes(1));
    const dry = mocked.importProspects.mock.calls[0][0];
    expect(dry).toMatchObject({ source: "Búsqueda IA", file_name: "Transportadoras en Bogotá", dry_run: true });
    expect(dry.rows).toEqual([
      {
        name: "Transportes Sabana SAS",
        kind: "empresa",
        country: "Colombia",
        city: "Bogotá",
        region: "Colombia",
        sector: "Transporte de carga",
        website: "transsabana.test",
        email: "info@transsabana.test",
        phone: "+57 601 555 1234",
        channel: "correo",
        source_url: "https://community.secop.gov.co/proceso/123",
        recent_award: "Contrato IDU-123 transporte",
        offer: "Plan de mantenimiento preventivo de la flota",
        service_line_id: 3,
        owner_id: SO.id,
      },
      {
        name: "Diseño de soporte en SolidWorks",
        kind: "proyecto_abierto",
        country: "México",
        region: "Latinoamérica",
        source_url: "https://www.workana.com/job/soporte-solidworks",
        offer: "Modelado y planos del soporte",
        service_line_id: 1,
        owner_id: SO.id,
        platform: "Workana",
        platform_url: "https://www.workana.com/job/soporte-solidworks",
      },
      expect.objectContaining({ name: "Carrocerías del Norte", conflict: true, conflict_note: "Carrocerías: choca con el empleo de Juan Pablo" }),
    ]);

    // revisión con la UI de Importar
    expect(await screen.findByText("2 nuevos · 1 duplicado · 0 inválidos")).toBeInTheDocument();
    const table = screen.getByRole("columnheader", { name: "Resultado" }).closest("table")!;
    expect(within(table).getAllByText("Nuevo")).toHaveLength(2);
    expect(within(table).getByRole("link", { name: "Carrocerías Norte SAS" })).toHaveAttribute("href", "/prospectos/acc-7");

    await user.click(screen.getByRole("button", { name: "Importar 2 nuevos" }));
    await waitFor(() => expect(mocked.importProspects).toHaveBeenCalledTimes(2));
    expect(mocked.importProspects.mock.calls[1][0]).toMatchObject({ source: "Búsqueda IA", dry_run: false, rows: dry.rows });
    expect(toast.success).toHaveBeenCalledWith("2 prospectos creados · 1 omitido");
    expect(await screen.findByText(/Importados 2, omitidos 1/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver el lote en Importar" })).toHaveAttribute("href", "/prospeccion?tab=importar");
    expect(screen.getByRole("link", { name: "Ver prospectos en frío" })).toHaveAttribute("href", "/prospectos?status=frio");
    // los creados quedan marcados como importados y no se pueden volver a incluir
    expect(screen.getAllByText("Importado")).toHaveLength(2);
    expect(screen.getByRole("checkbox", { name: "Incluir Transportes Sabana SAS" })).toHaveAttribute("aria-disabled", "true");
    expect(batchesChanged).toHaveBeenCalledTimes(1);
    window.removeEventListener("crm:prospecting-batches-changed", batchesChanged);
  });

  it("el lote nuevo refresca «Lotes recientes» de Importar (pestañas montadas a la vez)", async () => {
    const user = userEvent.setup();
    nav.search = "tab=buscar";
    mocked.searchProspects.mockResolvedValue(response({ candidates: [CANDIDATES[0]] }));
    mocked.importProspects.mockImplementation(async (b: { dry_run: boolean }) => ({
      batch_id: b.dry_run ? null : "b-9",
      created: b.dry_run ? 0 : 1,
      skipped: 0,
      rows: [{ index: 0, result: "nuevo", errors: [] }],
    }));
    mocked.importBatches.mockResolvedValueOnce([]).mockResolvedValue([
      {
        id: "b-9",
        source: "Búsqueda IA",
        file_name: "Transportadoras en Bogotá",
        row_count: 1,
        created_at: "2026-12-22T15:00:00Z",
        created_by: { code: "SM", full_name: SM.full_name },
        remaining: 1,
      },
    ]);
    render(<ProspeccionPage />);
    expect(await screen.findByText("Todavía no hay lotes")).toBeInTheDocument();
    await screen.findByText("Te quedan 3 de 5 búsquedas hoy");
    fireEvent.change(queryBox(), { target: { value: "Transportadoras en Bogotá" } });
    await user.click(submit());
    await user.click(await screen.findByRole("button", { name: "Revisar e importar (1)" }));
    await user.click(await screen.findByRole("button", { name: "Importar 1 nuevo" }));
    // «Lotes recientes» (pestaña Importar, montada) muestra el lote sin recargar la página
    expect(await screen.findByText("Búsqueda IA · Transportadoras en Bogotá")).toBeInTheDocument();
    expect(mocked.importBatches).toHaveBeenCalledTimes(2);
  });

  it("candidateToAccountInput: Freelancer.com también usa la evidencia como platform_url; empresa no", () => {
    const free = candidateToAccountInput(cand({ kind: "proyecto_abierto", source: "Freelancer.com", source_url: "https://freelancer.com/p/1" }), null);
    expect(free).toMatchObject({ platform: "Freelancer.com", platform_url: "https://freelancer.com/p/1" });
    expect(free).not.toHaveProperty("owner_id");
    const emp = candidateToAccountInput(cand({ source: "Workana" }), "m1");
    expect(emp).not.toHaveProperty("platform_url");
    expect(emp).not.toHaveProperty("conflict");
    expect(emp.owner_id).toBe("m1");
  });
});

describe("Buscar: espera, cancelación y errores", () => {
  it("estado de espera con aria-busy y región viva; cancelar aborta la petición", async () => {
    const user = userEvent.setup();
    let seen: AbortSignal | undefined;
    mocked.searchProspects.mockImplementation(
      (_body: unknown, signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          seen = signal;
          signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }),
    );
    render(<BuscarTab />);
    fireEvent.change(queryBox(), { target: { value: "Talleres CNC en México" } });
    await user.click(submit());
    const live = await screen.findByText(SEARCHING_TEXT);
    expect(live).toHaveAttribute("role", "status");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(submit()).toHaveAttribute("aria-busy", "true");
    expect(submit()).toBeDisabled();
    expect(screen.getByText(/igual cuenta para el límite de hoy/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Cancelar búsqueda/ }));
    expect(seen?.aborted).toBe(true);
    expect(await screen.findByText("Búsqueda cancelada. Si ya había empezado, cuenta para el límite de hoy.")).toBeInTheDocument();
    expect(submit()).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(mocked.searchQuota).toHaveBeenCalledTimes(2));
  });

  it("503: explica que un administrador debe configurar ANTHROPIC_API_KEY", async () => {
    const user = userEvent.setup();
    mocked.searchProspects.mockRejectedValue(new ApiError(503, "El generador con IA no está configurado"));
    render(<BuscarTab />);
    fireEvent.change(queryBox(), { target: { value: "Talleres CNC en México" } });
    await user.click(submit());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("La búsqueda con IA no está configurada.");
    expect(alert).toHaveTextContent("Un administrador debe definir ANTHROPIC_API_KEY");
    expect(within(alert).queryByRole("button", { name: /Intentar de nuevo/ })).not.toBeInTheDocument();
  });

  it("429: muestra el mensaje tal cual, sin reintentar", async () => {
    const user = userEvent.setup();
    mocked.searchProspects.mockRejectedValue(new ApiError(429, "Llegaste al límite de 5 búsquedas por hoy"));
    render(<BuscarTab />);
    fireEvent.change(queryBox(), { target: { value: "Talleres CNC en México" } });
    await user.click(submit());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Llegaste al límite de 5 búsquedas por hoy");
    expect(within(alert).queryByRole("button", { name: /Intentar de nuevo/ })).not.toBeInTheDocument();
  });

  it("502: mensaje tal cual e «Intentar de nuevo» repite la misma búsqueda", async () => {
    const user = userEvent.setup();
    mocked.searchProspects
      .mockRejectedValueOnce(new ApiError(502, "No se pudo completar la búsqueda; intenta de nuevo"))
      .mockResolvedValueOnce(response());
    render(<BuscarTab />);
    fireEvent.change(queryBox(), { target: { value: "Talleres CNC en México" } });
    await user.click(submit());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No se pudo completar la búsqueda; intenta de nuevo");
    await user.click(within(alert).getByRole("button", { name: /Intentar de nuevo/ }));
    expect(await screen.findByText("4 prospectos encontrados")).toBeInTheDocument();
    expect(mocked.searchProspects).toHaveBeenCalledTimes(2);
    expect(mocked.searchProspects.mock.calls[1][0]).toEqual(mocked.searchProspects.mock.calls[0][0]);
  });
});

describe("Buscar: motor CLI (trabajo en cola)", () => {
  type OnStatus = (s: "pendiente" | "en_proceso") => void;

  it("muestra el estado del motor y pasa de «En cola» a «Buscando…» hasta los resultados", async () => {
    const user = userEvent.setup();
    mocked.aiEngine.mockResolvedValue({ engine: "cli", online: true, workers: [{ id: "w", engine: "opencode", host: "pc-sara", last_seen_at: "2026-12-22T14:59:50Z" }] });
    let onStatus!: OnStatus;
    let resolve!: (v: ProspectSearchResponse) => void;
    mocked.searchProspects.mockImplementation(
      (_b: unknown, _s: AbortSignal, cb: OnStatus) =>
        new Promise<ProspectSearchResponse>((r) => {
          onStatus = cb;
          resolve = r;
        }),
    );
    render(<BuscarTab />);
    expect(await screen.findByTestId("ai-engine-status")).toHaveTextContent("Motor: opencode en pc-sara · en línea");
    fireEvent.change(queryBox(), { target: { value: "Talleres CNC en México" } });
    await user.click(submit());
    const live = screen.getByText(SEARCHING_TEXT);
    act(() => onStatus("pendiente"));
    expect(live).toHaveTextContent("En cola: esperando al worker…");
    expect(screen.getByText("Esperando a que el worker del colectivo tome la búsqueda.")).toBeInTheDocument();
    act(() => onStatus("en_proceso"));
    expect(live).toHaveTextContent("Buscando en internet… puede tardar hasta 7 minutos");
    expect(screen.getByText(/el trabajo puede terminar en el worker y la búsqueda igual cuenta para el límite de hoy/)).toBeInTheDocument();
    act(() => resolve(response()));
    expect(await screen.findByText("4 prospectos encontrados")).toBeInTheDocument();
  });

  it("motor apagado: aviso sin bloquear el botón", async () => {
    mocked.aiEngine.mockResolvedValue({ engine: "cli", online: false, workers: [{ id: "w", engine: "claude", host: "pc-jp", last_seen_at: "2026-12-22T13:00:00Z" }] });
    render(<BuscarTab />);
    const box = await screen.findByTestId("ai-engine-status");
    expect(box).toHaveTextContent("El motor de IA está apagado: alguien del colectivo debe encender el worker en su PC (npm run worker).");
    expect(box).toHaveTextContent("Último worker visto: pc-jp (Claude Code), hace 2 h.");
    expect(submit()).toBeEnabled();
  });

  it("trabajo vencido: mensaje tal cual e «Intentar de nuevo»", async () => {
    const user = userEvent.setup();
    const message = "El motor de IA no respondió. Revisa que el worker esté encendido.";
    mocked.searchProspects.mockRejectedValueOnce(new AiJobError("vencido", message)).mockResolvedValueOnce(response());
    render(<BuscarTab />);
    fireEvent.change(queryBox(), { target: { value: "Talleres CNC en México" } });
    await user.click(submit());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    await user.click(within(alert).getByRole("button", { name: /Intentar de nuevo/ }));
    expect(await screen.findByText("4 prospectos encontrados")).toBeInTheDocument();
  });

  it("en la página, la pestaña Buscar oculta no consulta el motor", async () => {
    nav.search = "tab=resumen";
    render(<ProspeccionPage />);
    await screen.findByRole("tab", { name: "Buscar" });
    await waitFor(() => expect(mocked.searchQuota).toHaveBeenCalled());
    expect(mocked.aiEngine).not.toHaveBeenCalled();
  });
});
