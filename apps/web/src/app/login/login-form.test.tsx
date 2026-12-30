import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mockReplace = jest.fn();
const mockRefresh = jest.fn();
let mockParams = new URLSearchParams();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, refresh: mockRefresh, push: jest.fn() }),
  useSearchParams: () => mockParams,
}));

const mockSignIn = jest.fn();
const mockReset = jest.fn();
jest.mock("@/lib/supabase/client", () => ({
  getSupabaseBrowserClient: () => ({ auth: { signInWithPassword: mockSignIn, resetPasswordForEmail: mockReset } }),
}));

import { LoginForm } from "./login-form";

beforeEach(() => {
  mockReplace.mockClear();
  mockRefresh.mockClear();
  mockSignIn.mockReset();
  mockSignIn.mockResolvedValue({ data: {}, error: null });
  mockReset.mockReset();
  mockReset.mockResolvedValue({ data: {}, error: null });
  mockParams = new URLSearchParams();
});

async function login(params: Record<string, string> = {}) {
  mockParams = new URLSearchParams(params);
  const user = userEvent.setup();
  render(<LoginForm />);
  await user.type(screen.getByLabelText("Correo"), "  sara@colectivo.test  ");
  await user.type(screen.getByLabelText("Contraseña"), "clave-de-prueba-123");
  await user.click(screen.getByRole("button", { name: /entrar/i }));
}

describe("LoginForm", () => {
  it("muestra el aviso de 'no está registrado' cuando ?denied=1", () => {
    mockParams = new URLSearchParams({ denied: "1", next: "/" });
    render(<LoginForm />);
    expect(screen.getByText(/no está registrado como integrante del colectivo/i)).toBeInTheDocument();
  });

  it("sin denied no muestra error", () => {
    render(<LoginForm />);
    expect(screen.queryByText(/no está registrado/i)).not.toBeInTheDocument();
  });

  it("inicia sesión con signInWithPassword (correo recortado) y navega al next seguro", async () => {
    await login({ next: "/prospectos?status=frio" });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/prospectos?status=frio"));
    expect(mockSignIn).toHaveBeenCalledWith({ email: "sara@colectivo.test", password: "clave-de-prueba-123" });
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("sin next va a /", async () => {
    await login();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
  });

  it.each([
    ["//evil.com"],
    ["//evil.com/login"],
    ["/\\evil.com"],
    ["\\\\evil.com"],
    ["https://evil.com"],
    ["http://evil.com/prospectos"],
    ["javascript:alert(1)"],
    ["/\t/evil.com"],
    ["evil.com"],
    [""],
  ])("rechaza next=%j y manda a /", async (next) => {
    await login({ next });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
  });

  it("conserva rutas internas con query y descarta el hash", async () => {
    await login({ next: "/proyectos/abc?tab=horas#x" });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/proyectos/abc?tab=horas"));
  });

  it("credenciales inválidas → mensaje en español y no navega", async () => {
    mockSignIn.mockResolvedValueOnce({ data: {}, error: { message: "Invalid login credentials" } });
    await login({ next: "/equipo" });
    expect(await screen.findByText("Correo o contraseña incorrectos.")).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("otro error de Supabase se muestra con su detalle", async () => {
    mockSignIn.mockResolvedValueOnce({ data: {}, error: { message: "Email not confirmed" } });
    await login();
    expect(await screen.findByText("No se pudo iniciar sesión: Email not confirmed")).toBeInTheDocument();
  });

  it("fallo de red del servicio de autenticación", async () => {
    mockSignIn.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await login();
    expect(await screen.findByText("No se pudo conectar con el servicio de autenticación.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /entrar/i })).toBeEnabled();
  });
});

describe("LoginForm: accesibilidad", () => {
  it("botón para mostrar/ocultar la contraseña", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    const input = screen.getByLabelText("Contraseña");
    expect(input).toHaveAttribute("type", "password");
    const toggle = screen.getByRole("button", { name: "Mostrar contraseña" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Ocultar contraseña" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Ocultar contraseña" }));
    expect(input).toHaveAttribute("type", "password");
  });

  it("el error se anuncia (role=alert) y marca los campos", async () => {
    mockSignIn.mockResolvedValueOnce({ data: {}, error: { message: "Invalid login credentials" } });
    await login();
    expect(await screen.findByRole("alert")).toHaveTextContent("Correo o contraseña incorrectos.");
    expect(screen.getByLabelText("Correo")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Correo")).toHaveFocus();
  });
});

describe("LoginForm: recuperar contraseña", () => {
  async function openRecover() {
    const user = userEvent.setup();
    render(<LoginForm />);
    await user.click(screen.getByRole("button", { name: "¿Olvidaste tu contraseña?" }));
    return user;
  }

  it("envía el enlace al correo escrito, con regreso a /auth/confirm", async () => {
    const user = await openRecover();
    expect(screen.getByRole("heading", { name: "Recuperar contraseña" })).toBeInTheDocument();
    expect(screen.getByLabelText("Correo")).toHaveFocus();
    await user.type(screen.getByLabelText("Correo"), "  sara@colectivo.test ");
    await user.click(screen.getByRole("button", { name: /enviar enlace/i }));
    expect(mockReset).toHaveBeenCalledWith("sara@colectivo.test", {
      redirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent("/cuenta/clave?recuperar=1")}`,
    });
    expect(await screen.findByRole("status")).toHaveTextContent("sara@colectivo.test");
    expect(screen.queryByRole("button", { name: /enviar enlace/i })).not.toBeInTheDocument();
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it("límite de correos: mensaje claro en español", async () => {
    mockReset.mockResolvedValue({ data: null, error: { status: 429, message: "email rate limit exceeded" } });
    const user = await openRecover();
    await user.type(screen.getByLabelText("Correo"), "sara@colectivo.test");
    await user.click(screen.getByRole("button", { name: /enviar enlace/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/demasiados correos/i);
  });

  it("volver a iniciar sesión conserva el correo", async () => {
    const user = await openRecover();
    await user.type(screen.getByLabelText("Correo"), "sara@colectivo.test");
    await user.click(screen.getByRole("button", { name: /volver a iniciar sesión/i }));
    expect(screen.getByLabelText("Contraseña")).toBeInTheDocument();
    expect(screen.getByLabelText("Correo")).toHaveValue("sara@colectivo.test");
  });

  it("?enlace=invalido abre la recuperación con el aviso de enlace vencido", () => {
    mockParams = new URLSearchParams({ enlace: "invalido" });
    render(<LoginForm />);
    expect(screen.getByRole("heading", { name: "Recuperar contraseña" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/no es válido o ya venció/i);
  });
});
