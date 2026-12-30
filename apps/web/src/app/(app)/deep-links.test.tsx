import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MEMBERS, SO, account, dashboard, project } from "@/test/fixtures";
import type { ProjectDetail } from "@/lib/types";

// URL controlable: cada prueba fija `nav.search` y `nav.pathname` antes de renderizar.
const nav = { pathname: "/prospectos", search: "", replace: jest.fn(), push: jest.fn(), back: jest.fn() };
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: nav.back, refresh: jest.fn() }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useParams: () => ({ id: "p-1" }),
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
      dashboard: jest.fn(),
      accounts: jest.fn(),
      projects: jest.fn(),
      project: jest.fn(),
      changeAccountStatus: jest.fn(),
      changeProjectStatus: jest.fn(),
      deleteTask: jest.fn(),
      deleteTimeEntry: jest.fn(),
      updateTask: jest.fn(),
    },
  };
});

import { api } from "@/lib/api";
import DashboardPage from "./page";
import ProspectosPage from "./prospectos/page";
import { parseProspectosParams, serializeProspectosParams } from "./prospectos/params";
import ProyectosPage from "./proyectos/page";
import ProjectPage from "./proyectos/[id]/page";
import { HoursTab } from "./proyectos/[id]/hours-tab";
import { TasksTab } from "./proyectos/[id]/tasks-tab";
import { BackLink, __setVisitedPages } from "./url-state";

const mocked = api as unknown as Record<string, jest.Mock>;

function setMobile(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }),
  });
}

function detail(over: Partial<ProjectDetail> = {}): ProjectDetail {
  const base = project();
  return {
    ...base,
    sold_by: null,
    tasks: [
      { id: "t-1", project_id: "p-1", title: "Diagnóstico inicial", status: "pendiente", assignee_id: null, due_date: "2026-12-20", position: 0, created_at: "2026-12-01T00:00:00Z" },
    ],
    time_entries: [
      { id: "te-1", project_id: "p-1", member_id: SO.id, hours: "2.5", worked_on: "2026-12-21", note: "Visita", created_at: "2026-12-21T00:00:00Z", member: SO },
    ],
    split: null,
    quote: null,
    ...over,
  } as ProjectDetail;
}

beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "queueMicrotask", "nextTick", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback", "performance", "hrtime"] });
  jest.setSystemTime(new Date("2026-12-22T15:00:00Z"));
});
afterAll(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllMocks();
  nav.search = "";
  nav.pathname = "/prospectos";
  setMobile(false);
  mocked.members.mockResolvedValue(MEMBERS);
  mocked.serviceLines.mockRejectedValue(new Error("sin red"));
  mocked.dashboard.mockResolvedValue(dashboard());
  mocked.accounts.mockResolvedValue([account()]);
  mocked.projects.mockResolvedValue([project(), project({ id: "p-3", name: "Proyecto en revisión", status: "revision" })]);
});

describe("Prospectos: filtros en la URL", () => {
  it("URL → filtros: la consulta y los controles salen de los parámetros", async () => {
    nav.search = "status=contactado&owner=" + SO.id + "&due=1&q=metal&view=kanban";
    render(<ProspectosPage />);
    await waitFor(() =>
      expect(mocked.accounts).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "contactado", owner_id: SO.id, due: true, q: "metal" }),
      ),
    );
    expect(screen.getByRole("checkbox", { name: /solo vencidos/i })).toBeChecked();
    expect(screen.getByLabelText("Estado")).toHaveValue("contactado");
    expect(screen.getByLabelText("Buscar")).toHaveValue("metal");
    // vista Kanban desde la URL
    expect(await screen.findByRole("region", { name: /Contactado: 1 cuenta/ })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("filtros → URL con router.replace sin scroll", async () => {
    const user = userEvent.setup();
    render(<ProspectosPage />);
    await screen.findByText("1 cuenta");
    await user.click(screen.getByRole("checkbox", { name: /solo vencidos/i }));
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/prospectos?due=1", { scroll: false }));
    await user.selectOptions(screen.getByLabelText("Estado"), "respondio");
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/prospectos?status=respondio&due=1", { scroll: false }));
  });

  it("parse/serialize ignoran valores inválidos y son inversos", () => {
    const st = parseProspectosParams(new URLSearchParams("status=inventado&kind=otro&view=raro&priority=1"));
    expect(st).toMatchObject({ status: "", kind: "", view: null, priority_only: true });
    const full = parseProspectosParams(new URLSearchParams("q=a&status=ganado&owner=x&kind=empresa&region=Andina&priority=1&due=1&view=tabla"));
    expect(serializeProspectosParams(full).toString()).toBe("q=a&status=ganado&owner=x&kind=empresa&region=Andina&priority=1&due=1&view=tabla");
  });
});

describe("Proyectos: vista, responsable y estado en la URL", () => {
  beforeEach(() => {
    nav.pathname = "/proyectos";
  });

  it("status=en_curso muestra solo esa columna y un chip para quitarlo", async () => {
    const user = userEvent.setup();
    nav.search = "status=en_curso";
    render(<ProyectosPage />);
    expect(await screen.findByText("1 proyecto")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /En curso: 1 proyecto/ })).toBeInTheDocument();
    expect(screen.queryByText("Proyecto en revisión")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /ver todos los estados/i }));
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/proyectos", { scroll: false }));
  });

  it("lead y view=tabla salen de la URL; cambiar de vista escribe la URL", async () => {
    const user = userEvent.setup();
    nav.search = `lead=${SO.id}&view=tabla`;
    render(<ProyectosPage />);
    await waitFor(() => expect(mocked.projects).toHaveBeenLastCalledWith({ lead_id: SO.id }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /kanban/i }));
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith(`/proyectos?lead=${SO.id}&view=kanban`, { scroll: false }));
  });

  it("en celular (< md) la vista por defecto es la tabla", async () => {
    setMobile(true);
    render(<ProyectosPage />);
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /En curso/ })).not.toBeInTheDocument();
  });

  it("en escritorio la vista por defecto es Kanban", async () => {
    render(<ProyectosPage />);
    expect(await screen.findByRole("region", { name: /En curso: 1 proyecto/ })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("Mover a…: nombre accesible propio y el foco vuelve al disparador en la nueva columna", async () => {
    const user = userEvent.setup();
    mocked.changeProjectStatus.mockResolvedValue({ ...project(), status: "revision" });
    render(<ProyectosPage />);
    const trigger = await screen.findByRole("button", { name: "Mover “Plan de mantenimiento de flota” a otro estado" });
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitemradio", { name: /Revisión/ }));
    await waitFor(() => expect(mocked.changeProjectStatus).toHaveBeenCalledWith("p-1", { status: "revision" }));
    const column = await screen.findByRole("region", { name: /Revisión: 2 proyectos/ });
    const moved = within(column).getByRole("button", { name: "Mover “Plan de mantenimiento de flota” a otro estado" });
    await waitFor(() => expect(moved).toHaveFocus());
  });
});

describe("Tablero → Proyectos por estado", () => {
  it("cada fila enlaza a /proyectos?status=<estado>", async () => {
    nav.pathname = "/";
    render(<DashboardPage />);
    const link = await screen.findByRole("link", { name: /^En curso:/ });
    expect(link).toHaveAttribute("href", "/proyectos?status=en_curso");
  });
});

describe("Ficha de proyecto: pestaña en la URL", () => {
  beforeEach(() => {
    nav.pathname = "/proyectos/p-1";
    mocked.project.mockResolvedValue(detail());
  });

  it("tab=horas abre Horas y cambiar de pestaña escribe la URL", async () => {
    const user = userEvent.setup();
    nav.search = "tab=horas";
    render(<ProjectPage />);
    expect(await screen.findByRole("tab", { name: "Horas", selected: true })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Tareas/ }));
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/proyectos/p-1?tab=tareas", { scroll: false }));
    await user.click(screen.getByRole("tab", { name: "Resumen" }));
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/proyectos/p-1", { scroll: false }));
  });
});

describe("BackLink", () => {
  it("con historial dentro de la app usa router.back()", async () => {
    const user = userEvent.setup();
    __setVisitedPages(2);
    window.history.pushState({}, "", "/proyectos/p-1");
    render(<BackLink href="/proyectos">Proyectos</BackLink>);
    await user.click(screen.getByRole("link", { name: /Proyectos/ }));
    expect(nav.back).toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("enlace abierto directo: va a la lista", async () => {
    const user = userEvent.setup();
    __setVisitedPages(1);
    render(<BackLink href="/proyectos">Proyectos</BackLink>);
    await user.click(screen.getByRole("link", { name: /Proyectos/ }));
    expect(nav.push).toHaveBeenCalledWith("/proyectos");
    expect(nav.back).not.toHaveBeenCalled();
  });
});

describe("Borrar pide confirmación", () => {
  it("tarea: no se borra hasta confirmar", async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    mocked.deleteTask.mockResolvedValue({ deleted: true });
    render(<TasksTab project={detail()} onChange={onChange} />);
    // la fecha vencida se dice con texto, no solo con color
    expect(screen.getByText("vencida")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Eliminar tarea Diagnóstico inicial" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/Diagnóstico inicial/)).toBeInTheDocument();
    expect(mocked.deleteTask).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(mocked.deleteTask).toHaveBeenCalledWith("t-1"));
    await waitFor(() => expect(screen.queryByText("Diagnóstico inicial")).not.toBeInTheDocument());
  });

  it("tarea: cancelar no borra", async () => {
    const user = userEvent.setup();
    render(<TasksTab project={detail()} onChange={jest.fn()} />);
    await user.click(screen.getByRole("button", { name: "Eliminar tarea Diagnóstico inicial" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));
    expect(mocked.deleteTask).not.toHaveBeenCalled();
    expect(screen.getByText("Diagnóstico inicial")).toBeInTheDocument();
  });

  it("registro de horas: confirma antes de borrar (afecta el reparto)", async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    mocked.deleteTimeEntry.mockResolvedValue({ deleted: true });
    render(<HoursTab project={detail()} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: /Eliminar registro de horas: 2,5 h de Sara Ortegón/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/reparto/)).toBeInTheDocument();
    expect(mocked.deleteTimeEntry).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(mocked.deleteTimeEntry).toHaveBeenCalledWith("te-1"));
    expect(onChange).toHaveBeenCalled();
  });

  it("horas: acepta coma decimal y avisa cuando se excede lo estimado", async () => {
    const user = userEvent.setup();
    render(<HoursTab project={detail({ estimated_hours: "2" })} onChange={jest.fn()} />);
    expect(screen.getByText(/Excedido \+0,5 h/)).toBeInTheDocument();
    const input = screen.getByLabelText("Horas");
    expect(input).toHaveAttribute("inputmode", "decimal");
    await screen.findByRole("option", { name: /SO · Sara/ });
    await user.selectOptions(screen.getByLabelText("Integrante"), SO.id);
    await user.type(input, "2,5");
    expect(screen.getByRole("button", { name: /Registrar/ })).toBeEnabled();
  });
});
