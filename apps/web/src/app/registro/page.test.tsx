import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockLocation, restoreLocation } from "@/test/location";

let mockParams = new URLSearchParams();
jest.mock("next/navigation", () => ({
  useSearchParams: () => mockParams,
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), refresh: jest.fn() }),
}));

const mockSignIn = jest.fn();
jest.mock("@/lib/supabase/client", () => ({
  getSupabaseBrowserClient: () => ({ auth: { signInWithPassword: mockSignIn } }),
}));

import RegistroPage from "./page";

const INVITE = { code: "SO", full_name: "Sara Ortegón", role: "Mantenimiento y flotas", color: "#3D5A8A", used: false };

function res(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

let fetchMock: jest.Mock;
let loc: ReturnType<typeof mockLocation>;

beforeEach(() => {
  mockSignIn.mockReset();
  mockSignIn.mockResolvedValue({ data: {}, error: null });
  fetchMock = jest.fn(async () => res(200, INVITE));
  global.fetch = fetchMock as unknown as typeof fetch;
  loc = mockLocation("/registro?t=tok%2B1");
});
afterEach(() => restoreLocation());

function open(token: string | null = "tok+1") {
  mockParams = new URLSearchParams(token === null ? {} : { t: token });
  return render(<RegistroPage />);
}

async function fill(password: string, confirm: string) {
  const user = userEvent.setup();
  await screen.findByText("Hola, Sara Ortegón");
  await user.type(screen.getByLabelText("Tu correo"), "sara@colectivo.test");
  await user.type(screen.getByLabelText(/^Contraseña/), password);
  await user.type(screen.getByLabelText("Repítela"), confirm);
  await user.click(screen.getByRole("button", { name: /crear mi usuario/i }));
}

describe("/registro", () => {
  it("carga la invitación con GET /api/registro?t=… y saluda a la integrante", async () => {
    open();
    expect(screen.getByText(/revisando tu enlace/i)).toBeInTheDocument();
    expect(await screen.findByText("Hola, Sara Ortegón")).toBeInTheDocument();
    expect(screen.getByText("SO")).toBeInTheDocument();
    expect(screen.getByText(/Mantenimiento y flotas · crea tu usuario/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("http://api.test/api/registro?t=tok%2B1", { cache: "no-store" });
  });

  it("sin token muestra 'no es válido' y no llama a la API", async () => {
    open(null);
    expect(await screen.findByText("Este enlace no es válido.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: /iniciar sesión/i })).toHaveAttribute("href", "/login");
  });

  it("enlace inválido o vencido muestra el mensaje de la API", async () => {
    fetchMock.mockResolvedValueOnce(res(404, { statusCode: 404, message: "El enlace no existe o venció." }));
    open();
    expect(await screen.findByText("El enlace no existe o venció.")).toBeInTheDocument();
  });

  it("error sin cuerpo JSON muestra 'Error <status>'", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502, json: async () => { throw new SyntaxError("x"); } } as unknown as Response);
    open();
    expect(await screen.findByText("Error 502")).toBeInTheDocument();
  });

  it("used: true → 'ya está creado'", async () => {
    fetchMock.mockResolvedValueOnce(res(200, { ...INVITE, used: true }));
    open();
    expect(await screen.findByText("Sara Ortegón, tu usuario ya está creado.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /crear mi usuario/i })).not.toBeInTheDocument();
  });

  it("contraseña de menos de 10 caracteres bloquea el envío", async () => {
    open();
    await fill("corta123", "corta123");
    expect(await screen.findByText("Usa al menos 10 caracteres.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1); // solo el GET
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it("confirmación distinta bloquea el envío", async () => {
    open();
    await fill("una-clave-larga-1", "una-clave-larga-2");
    expect(await screen.findByText("Las contraseñas no coinciden.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("éxito: POST /api/registro → signInWithPassword → redirige a /", async () => {
    const order: string[] = [];
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") order.push("post");
      return res(200, init?.method === "POST" ? { ok: true } : INVITE);
    });
    mockSignIn.mockImplementation(async () => {
      order.push("signIn");
      return { data: {}, error: null };
    });
    loc.replace.mockImplementation(() => order.push("redirect"));

    open();
    await fill("una-clave-larga-1", "una-clave-larga-1");

    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith("/"));
    expect(order).toEqual(["post", "signIn", "redirect"]);
    const post = fetchMock.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(post[0]).toBe("http://api.test/api/registro");
    expect(post[1].headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(post[1].body)).toEqual({ token: "tok+1", email: "sara@colectivo.test", password: "una-clave-larga-1" });
    expect(mockSignIn).toHaveBeenCalledWith({ email: "sara@colectivo.test", password: "una-clave-larga-1" });
  });

  it("error de la API al crear (mensajes array) se muestra y no inicia sesión", async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? res(400, { message: ["email must be an email", "Ese correo ya existe"] }) : res(200, INVITE),
    );
    open();
    await fill("una-clave-larga-1", "una-clave-larga-1");
    expect(await screen.findByText("email must be an email · Ese correo ya existe")).toBeInTheDocument();
    expect(mockSignIn).not.toHaveBeenCalled();
    expect(loc.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /crear mi usuario/i })).toBeEnabled();
  });

  it("usuario creado pero signIn falla → indica entrar desde el login", async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => res(200, init?.method === "POST" ? { ok: true } : INVITE));
    mockSignIn.mockResolvedValueOnce({ data: {}, error: { message: "x" } });
    open();
    await fill("una-clave-larga-1", "una-clave-larga-1");
    expect(await screen.findByText("Usuario creado. Entra desde la página de inicio de sesión.")).toBeInTheDocument();
    expect(loc.replace).not.toHaveBeenCalled();
  });
});

describe("/registro: errores por campo", () => {
  it("la contraseña corta queda bajo su campo, con aria-invalid y foco", async () => {
    open();
    await fill("corta123", "corta123");
    const pass = screen.getByLabelText(/^Contraseña/);
    expect(await screen.findByRole("alert")).toHaveTextContent("Usa al menos 10 caracteres.");
    expect(pass).toHaveAttribute("aria-invalid", "true");
    expect(pass).toHaveAccessibleDescription("Usa al menos 10 caracteres.");
    expect(pass).toHaveFocus();
  });

  it("confirmación distinta marca el campo 'Repítela'", async () => {
    open();
    await fill("una-clave-larga-1", "una-clave-larga-2");
    const confirm = screen.getByLabelText("Repítela");
    expect(await screen.findByRole("alert")).toHaveTextContent("Las contraseñas no coinciden.");
    expect(confirm).toHaveAttribute("aria-invalid", "true");
    expect(confirm).toHaveFocus();
  });

  it("los dos campos de contraseña tienen botón mostrar/ocultar", async () => {
    open();
    await screen.findByText("Hola, Sara Ortegón");
    expect(screen.getAllByRole("button", { name: "Mostrar contraseña" })).toHaveLength(2);
  });
});
