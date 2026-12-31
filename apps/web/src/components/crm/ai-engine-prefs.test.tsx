import { fireEvent, render, screen, waitFor } from "@testing-library/react";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return { ...actual, api: { aiEnginePrefs: jest.fn(), updateAiEnginePrefs: jest.fn() } };
});

import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { AI_ENGINE_PREFS_HELP, AiEnginePrefsCard, ANTIGRAVITY_WARNING, PreferredEngineLink } from "./ai-engine-prefs";

const getPrefs = api.aiEnginePrefs as jest.Mock;
const putPrefs = api.updateAiEnginePrefs as jest.Mock;

beforeEach(() => {
  getPrefs.mockReset();
  putPrefs.mockReset();
  (toast.success as jest.Mock).mockClear();
  (toast.error as jest.Mock).mockClear();
});

describe("AiEnginePrefsCard", () => {
  it("muestra los dos selects con lo guardado, las opciones y el texto de ayuda", async () => {
    getPrefs.mockResolvedValue({ busqueda: "auto", mensaje: "claude" });
    render(<AiEnginePrefsCard />);
    const buscar = (await screen.findByLabelText("Para buscar prospectos")) as HTMLSelectElement;
    const mensaje = screen.getByLabelText("Para redactar mensajes") as HTMLSelectElement;
    expect(buscar.value).toBe("auto");
    expect(mensaje.value).toBe("claude");
    expect([...buscar.options].map((o) => o.text)).toEqual(["Automático (recomendado)", "Claude Code", "OpenCode", "Gemini CLI", "Antigravity"]);
    expect(screen.getByText(AI_ENGINE_PREFS_HELP)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Guardar/ })).toBeDisabled();
  });

  it("Antigravity muestra su advertencia; guardar manda PUT y avisa", async () => {
    getPrefs.mockResolvedValue({ busqueda: "auto", mensaje: "auto" });
    putPrefs.mockResolvedValue({ busqueda: "antigravity", mensaje: "auto" });
    render(<AiEnginePrefsCard />);
    const buscar = await screen.findByLabelText("Para buscar prospectos");
    expect(screen.queryByText(ANTIGRAVITY_WARNING)).not.toBeInTheDocument();
    fireEvent.change(buscar, { target: { value: "antigravity" } });
    expect(screen.getByText(ANTIGRAVITY_WARNING)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Preferencia guardada"));
    expect(putPrefs).toHaveBeenCalledWith({ busqueda: "antigravity", mensaje: "auto" });
    expect(screen.getByRole("button", { name: /Guardar/ })).toBeDisabled();
  });

  it("si guardar falla, avisa con el error y conserva la elección", async () => {
    getPrefs.mockResolvedValue({ busqueda: "auto", mensaje: "auto" });
    putPrefs.mockRejectedValue(new ApiError(503, "No se pudo leer o guardar tu preferencia. Intenta de nuevo."));
    render(<AiEnginePrefsCard />);
    fireEvent.change(await screen.findByLabelText("Para redactar mensajes"), { target: { value: "gemini" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect((screen.getByLabelText("Para redactar mensajes") as HTMLSelectElement).value).toBe("gemini");
    expect(screen.getByRole("button", { name: /Guardar/ })).toBeEnabled();
  });

  it("si no se puede leer, muestra el estado de error con reintento", async () => {
    getPrefs.mockRejectedValueOnce(new ApiError(503, "x")).mockResolvedValueOnce({ busqueda: "auto", mensaje: "auto" });
    render(<AiEnginePrefsCard />);
    fireEvent.click(await screen.findByRole("button", { name: /Reintentar/i }));
    expect(await screen.findByLabelText("Para buscar prospectos")).toBeInTheDocument();
  });
});

describe("PreferredEngineLink", () => {
  it("muestra el motor preferido con enlace a Mi cuenta", async () => {
    getPrefs.mockResolvedValue({ busqueda: "antigravity", mensaje: "auto" });
    render(<PreferredEngineLink kind="busqueda" />);
    expect(await screen.findByTestId("preferred-engine")).toHaveTextContent("Motor preferido: Antigravity · Cambiar");
    expect(screen.getByRole("link", { name: "Cambiar" })).toHaveAttribute("href", "/cuenta");
  });

  it("no muestra nada en automático, si falla o si no está activo", async () => {
    getPrefs.mockResolvedValue({ busqueda: "antigravity", mensaje: "auto" });
    const { container } = render(<PreferredEngineLink kind="mensaje" />);
    await waitFor(() => expect(getPrefs).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();

    getPrefs.mockReset().mockRejectedValue(new Error("red"));
    const failed = render(<PreferredEngineLink kind="busqueda" />);
    await waitFor(() => expect(getPrefs).toHaveBeenCalled());
    expect(failed.container).toBeEmptyDOMElement();
    expect(toast.error).not.toHaveBeenCalled();

    getPrefs.mockReset();
    render(<PreferredEngineLink kind="busqueda" active={false} />);
    expect(getPrefs).not.toHaveBeenCalled();
  });
});
