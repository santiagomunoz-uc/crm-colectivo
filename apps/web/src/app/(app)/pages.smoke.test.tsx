import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BARE_PROJECT, MEMBERS, ORPHAN_ACCOUNT, TEMPLATES, account, dashboard, project } from "@/test/fixtures";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/lib/supabase/client", () => ({
  getSupabaseBrowserClient: () => ({
    auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }) },
  }),
}));
jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return {
    ...actual,
    api: {
      members: jest.fn(),
      serviceLines: jest.fn(),
      templates: jest.fn(),
      dashboard: jest.fn(),
      accounts: jest.fn(),
      projects: jest.fn(),
      changeAccountStatus: jest.fn(),
      changeProjectStatus: jest.fn(),
    },
  };
});

import { api } from "@/lib/api";
import DashboardPage from "./page";
import ProspectosPage from "./prospectos/page";
import ProyectosPage from "./proyectos/page";
import EquipoPage from "./equipo/page";
import PlantillasPage from "./plantillas/page";

const mocked = api as unknown as Record<string, jest.Mock>;
const plain = (s: string | null) => (s ?? "").replace(/[\u00a0\u202f]/g, " ");

beforeAll(() => {
  // Solo se congela la fecha (22-dic-2026, Bogotá); los timers siguen reales para findBy*.
  jest.useFakeTimers({ doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "queueMicrotask", "nextTick", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback", "performance", "hrtime"] });
  jest.setSystemTime(new Date("2026-12-22T15:00:00Z"));
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  mocked.members.mockResolvedValue(MEMBERS);
  mocked.serviceLines.mockRejectedValue(new Error("sin red")); // usa el respaldo local
  mocked.templates.mockResolvedValue(TEMPLATES);
  mocked.dashboard.mockResolvedValue(dashboard());
  mocked.accounts.mockResolvedValue([account(), ORPHAN_ACCOUNT, account({ id: "acc-3", name: "Talleres Unidos", status: "ganado", owner_id: SM_ID(), owner: undefined, next_followup_at: null })]);
  mocked.projects.mockResolvedValue([project(), BARE_PROJECT, project({ id: "p-3", name: "Proyecto cerrado viejo", status: "cerrado" })]);
});

function SM_ID() {
  return MEMBERS[1].id;
}

describe("Tablero", () => {
  it("muestra KPIs, embudo vs meta, seguimientos y horas", async () => {
    render(<DashboardPage />);
    expect(screen.getByRole("heading", { name: "Tablero" })).toBeInTheDocument();
    expect(screen.getByText("Resumen de diciembre de 2026")).toBeInTheDocument();
    expect(await screen.findByText("72")).toBeInTheDocument();
    expect(screen.getByText("Proyectos abiertos")).toBeInTheDocument();
    expect(screen.getAllByText((_, el) => el?.tagName === "P" && plain(el.textContent) === "$ 4.500.000")).toHaveLength(1);
    expect(screen.getByText("Embudo del mes vs. meta")).toBeInTheDocument();
    expect(screen.getByText("Diagnósticos")).toBeInTheDocument();
    expect(screen.getByText("Seguimientos para hoy")).toBeInTheDocument();
    expect(screen.getByText("Empezar por estos diez")).toBeInTheDocument();
    // cuenta sin responsable y sin fecha de seguimiento no rompe
    expect(screen.getByText(ORPHAN_ACCOUNT.name)).toBeInTheDocument();
    expect(screen.getByText("vencido")).toBeInTheDocument(); // 20-dic < hoy 22-dic
    // proyectos por estado: todas las etiquetas
    expect(screen.getByText("Anticipo pendiente")).toBeInTheDocument();
    expect(screen.getByText("Soporte (15 días)")).toBeInTheDocument();
    expect(screen.getByText("Horas de este mes por integrante")).toBeInTheDocument();
    expect(screen.getByText("Sara Ortegón")).toBeInTheDocument();
    expect(screen.getByText("12,5 h")).toBeInTheDocument();
  });

  it("vacío: textos de estado vacío", async () => {
    mocked.dashboard.mockResolvedValue(dashboard({ followups_due: [], top_priority: [], hours_month_by_member: [] }));
    render(<DashboardPage />);
    expect(await screen.findByText("Nada pendiente hoy")).toBeInTheDocument();
    expect(screen.getByText("Sin prioridades")).toBeInTheDocument();
    expect(screen.getByText("Sin horas registradas este mes")).toBeInTheDocument();
  });

  it("error de la API → estado de error con Reintentar", async () => {
    mocked.dashboard.mockRejectedValue(new Error("caída"));
    render(<DashboardPage />);
    expect(await screen.findByText("No se pudieron cargar los datos")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});

describe("Prospectos", () => {
  it("tabla con cuentas, estados en español y cuenta sin responsable/país", async () => {
    render(<ProspectosPage />);
    expect(screen.getByRole("heading", { name: "Prospectos" })).toBeInTheDocument();
    expect(await screen.findByText("3 cuentas")).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Metalmecánica Andina SAS")).toBeInTheDocument();
    expect(within(table).getByText(ORPHAN_ACCOUNT.name)).toBeInTheDocument();
    expect(within(table).getByText("Contactado")).toBeInTheDocument();
    expect(within(table).getByText("En frío")).toBeInTheDocument();
    expect(within(table).getByText("Ganado")).toBeInTheDocument();
    expect(within(table).getAllByText("Bogotá, Colombia")).toHaveLength(2);
    expect(within(table).getByText("Proyecto abierto")).toBeInTheDocument();
    expect(plain(within(table).getByText(/US\$ 250/).textContent)).toBe("US$ 250 – US$ 500");
    expect(within(table).getByText("hoy")).toBeInTheDocument();
    expect(mocked.accounts).toHaveBeenCalledWith({
      status: undefined, owner_id: undefined, kind: undefined, region: undefined, q: undefined, priority_only: undefined, due: undefined,
    });
  });

  it("el filtro 'Solo vencidos' pide due=true", async () => {
    const user = userEvent.setup();
    render(<ProspectosPage />);
    await screen.findByText("3 cuentas");
    await user.click(screen.getByRole("checkbox", { name: /solo vencidos/i }));
    expect(mocked.accounts).toHaveBeenLastCalledWith(expect.objectContaining({ due: true }));
    expect(screen.getByRole("button", { name: /limpiar/i })).toBeInTheDocument();
  });

  it("vacío sin filtros", async () => {
    mocked.accounts.mockResolvedValue([]);
    render(<ProspectosPage />);
    expect(await screen.findByText("Todavía no hay cuentas")).toBeInTheDocument();
  });
});

describe("Proyectos", () => {
  it("kanban por estado, proyecto sin cuenta/monto/responsable no rompe", async () => {
    render(<ProyectosPage />);
    expect(screen.getByRole("heading", { name: "Proyectos" })).toBeInTheDocument();
    expect(await screen.findByText("3 proyectos")).toBeInTheDocument();
    expect(screen.getByText("Plan de mantenimiento de flota")).toBeInTheDocument();
    expect(screen.getByText(BARE_PROJECT.name)).toBeInTheDocument();
    expect(screen.getByText("Sin cuenta")).toBeInTheDocument();
    for (const label of ["Propuesta", "Anticipo pendiente", "En curso", "Revisión", "Entregado", "Soporte (15 días)", "Cerrado", "Cancelado"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getAllByText("Sin proyectos").length).toBeGreaterThan(0);
  });

  it("vista tabla: monto en COP y '—' sin monto", async () => {
    const user = userEvent.setup();
    render(<ProyectosPage />);
    await screen.findByText("3 proyectos");
    await user.click(screen.getByRole("button", { name: /lista/i }));
    const table = await screen.findByRole("table");
    const cells = within(table).getAllByRole("cell").map((c) => plain(c.textContent));
    expect(cells).toContain("$ 4.500.000");
    expect(cells).toContain("—");
    expect(within(table).getByText(/Sin cuenta · A medida/)).toBeInTheDocument();
    expect(within(table).getAllByText(/Metalmecánica Andina SAS · Flota al día/)).toHaveLength(2);
  });
});

describe("Equipo", () => {
  it("una tarjeta por integrante del seed con cuentas, proyectos y horas", async () => {
    render(<EquipoPage />);
    expect(screen.getByRole("heading", { name: "Equipo" })).toBeInTheDocument();
    for (const m of MEMBERS) expect(await screen.findByText(m.full_name)).toBeInTheDocument();
    expect(await screen.findByText("12,5 h")).toBeInTheDocument();
    expect(screen.getAllByText("Cuentas a cargo (1)")).toHaveLength(2); // SO y SM
    expect(screen.getByText("Proyectos abiertos que lidera (1)")).toBeInTheDocument(); // SO, sin contar el cerrado
    expect(screen.getAllByText("Sin cuentas asignadas")).toHaveLength(2);
    expect(screen.getByText("Mantenimiento y flotas", { selector: "span" })).toBeInTheDocument();
  });
});

describe("Plantillas", () => {
  it("lista plantillas con audiencia/idioma en español y resalta marcadores", async () => {
    render(<PlantillasPage />);
    expect(screen.getByRole("heading", { name: "Plantillas" })).toBeInTheDocument();
    expect(await screen.findByText("Proyecto abierto · español")).toBeInTheDocument();
    expect(screen.getByText("Taller · Inglés")).toBeInTheDocument();
    expect(screen.getAllByText("[nombre]")[0].tagName).toBe("MARK");
  });

  it("filtra por idioma", async () => {
    const user = userEvent.setup();
    render(<PlantillasPage />);
    await screen.findByText("Proyecto abierto · español");
    await user.selectOptions(screen.getByLabelText("Idioma"), "en");
    expect(screen.queryByText("Proyecto abierto · español")).not.toBeInTheDocument();
    expect(screen.getByText("Taller o fabricante · inglés")).toBeInTheDocument();
  });
});
