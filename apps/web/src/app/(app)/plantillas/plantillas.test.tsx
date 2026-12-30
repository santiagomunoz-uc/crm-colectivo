import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TEMPLATES } from "@/test/fixtures";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/lib/supabase/client", () => ({
  getSupabaseBrowserClient: () => ({
    auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }) },
  }),
}));
jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return {
    ...actual,
    api: { templates: jest.fn(), createTemplate: jest.fn(), updateTemplate: jest.fn(), deleteTemplate: jest.fn() },
  };
});
const invalidate = jest.fn();
jest.mock("@/hooks/use-catalogs", () => ({ invalidateCatalog: (k: string) => invalidate(k) }));

import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import PlantillasPage from "./page";
import { validateTemplate } from "./template-dialog";

const mocked = api as unknown as Record<string, jest.Mock>;

beforeEach(() => {
  Object.values(mocked).forEach((m) => m.mockReset());
  invalidate.mockClear();
  (toast.success as jest.Mock).mockClear();
  (toast.error as jest.Mock).mockClear();
  mocked.templates.mockResolvedValue(TEMPLATES);
});

async function renderPage() {
  const user = userEvent.setup();
  render(<PlantillasPage />);
  await screen.findByText("Proyecto abierto · español");
  return user;
}

describe("validateTemplate", () => {
  it("exige nombre y cuerpo y respeta los máximos (120 / 4000)", () => {
    expect(validateTemplate({ name: " ", language: "es", audience: "general", body: "" })).toEqual({
      name: "Ponle un nombre a la plantilla.",
      body: "Escribe el mensaje base.",
    });
    expect(validateTemplate({ name: "x".repeat(121), language: "es", audience: "general", body: "y".repeat(4001) })).toEqual({
      name: "Máximo 120 caracteres.",
      body: "Máximo 4000 caracteres.",
    });
    expect(validateTemplate({ name: "Ok", language: "de", audience: "taller", body: "Hallo [name]" })).toEqual({});
  });
});

describe("Plantillas · crear, editar, eliminar", () => {
  it("el subtítulo explica que son la base y que la IA personaliza", async () => {
    await renderPage();
    expect(screen.getByText(/el generador con IA toma la plantilla como guía y la personaliza/)).toBeInTheDocument();
  });

  it("Nueva plantilla: valida, muestra la vista previa con marcadores y crea", async () => {
    const user = await renderPage();
    mocked.createTemplate.mockResolvedValue({ id: "t-9", name: "Flotas", language: "en", audience: "taller", body: "Hi [name]" });
    await user.click(screen.getByRole("button", { name: /nueva plantilla/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Nueva plantilla" })).toBeInTheDocument();
    expect(within(dialog).getByText(/Usa \[corchetes\] para lo que se personaliza: \[nombre\], \[empresa\], \[proyecto\]/)).toBeInTheDocument();

    // enviar vacío: errores accesibles, sin llamada
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
    expect(within(dialog).getByText("Ponle un nombre a la plantilla.")).toBeInTheDocument();
    expect(within(dialog).getByText("Escribe el mensaje base.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Nombre *")).toHaveAttribute("aria-invalid", "true");
    expect(mocked.createTemplate).not.toHaveBeenCalled();

    // opciones con etiquetas en español
    const audience = within(dialog).getByLabelText("Público");
    expect(within(audience).getAllByRole("option").map((o) => o.textContent)).toEqual(["Proyecto abierto", "Taller", "Software", "General"]);
    expect(within(within(dialog).getByLabelText("Idioma")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Español", "Inglés", "Alemán"]);

    await user.type(within(dialog).getByLabelText("Nombre *"), "  Flotas  ");
    await user.selectOptions(within(dialog).getByLabelText("Idioma"), "en");
    await user.selectOptions(audience, "taller");
    await user.type(within(dialog).getByLabelText("Cuerpo *"), "Hi [[name], about [[company]");
    const preview = within(dialog).getByRole("region", { name: "Vista previa" });
    expect(within(preview).getByText("[name]").tagName).toBe("MARK");
    expect(within(preview).getByText("[company]").tagName).toBe("MARK");
    expect(preview).toHaveTextContent("2 marcadores");

    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
    expect(mocked.createTemplate).toHaveBeenCalledWith({ name: "Flotas", language: "en", audience: "taller", body: "Hi [name], about [company]" });
    expect(toast.success).toHaveBeenCalledWith("Plantilla creada");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocked.templates).toHaveBeenCalledTimes(2); // la lista se refresca
    expect(invalidate).toHaveBeenCalledWith("templates");
  });

  it("si la API falla el diálogo queda abierto y muestra el error", async () => {
    const user = await renderPage();
    mocked.createTemplate.mockRejectedValue(new ApiError(400, "name must be shorter than or equal to 120 characters"));
    await user.click(screen.getByRole("button", { name: /nueva plantilla/i }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Nombre *"), "X");
    await user.type(within(dialog).getByLabelText("Cuerpo *"), "Hola");
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("name must be shorter than or equal to 120 characters", expect.anything()));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mocked.templates).toHaveBeenCalledTimes(1);
  });

  it("Editar: precarga la plantilla y guarda con PATCH", async () => {
    const user = await renderPage();
    mocked.updateTemplate.mockResolvedValue({ ...TEMPLATES[1], name: "Taller · inglés v2" });
    await user.click(screen.getByRole("button", { name: "Editar plantilla Taller o fabricante · inglés" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Editar plantilla" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Nombre *")).toHaveValue("Taller o fabricante · inglés");
    expect(within(dialog).getByLabelText("Idioma")).toHaveValue("en");
    expect(within(dialog).getByLabelText("Público")).toHaveValue("taller");
    expect(within(dialog).getByLabelText("Cuerpo *")).toHaveValue(TEMPLATES[1].body);

    await user.clear(within(dialog).getByLabelText("Nombre *"));
    await user.type(within(dialog).getByLabelText("Nombre *"), "Taller · inglés v2");
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
    expect(mocked.updateTemplate).toHaveBeenCalledWith("t-2", {
      name: "Taller · inglés v2",
      language: "en",
      audience: "taller",
      body: TEMPLATES[1].body,
    });
    expect(toast.success).toHaveBeenCalledWith("Plantilla actualizada");
    await waitFor(() => expect(mocked.templates).toHaveBeenCalledTimes(2));
  });

  it("Eliminar pide confirmación; cancelar no borra, confirmar sí", async () => {
    const user = await renderPage();
    mocked.deleteTemplate.mockResolvedValue({ ok: true });
    await user.click(screen.getByRole("button", { name: "Eliminar plantilla Proyecto abierto · español" }));
    let alert = await screen.findByRole("alertdialog");
    expect(alert).toHaveTextContent("Se eliminará “Proyecto abierto · español”. No se puede deshacer.");
    await user.click(within(alert).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(mocked.deleteTemplate).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Eliminar plantilla Proyecto abierto · español" }));
    alert = await screen.findByRole("alertdialog");
    await user.click(within(alert).getByRole("button", { name: "Eliminar" }));
    expect(mocked.deleteTemplate).toHaveBeenCalledWith("t-1");
    expect(toast.success).toHaveBeenCalledWith("Plantilla eliminada");
    await waitFor(() => expect(mocked.templates).toHaveBeenCalledTimes(2));
    expect(invalidate).toHaveBeenCalledWith("templates");
  });

  it("sin plantillas: estado vacío con botón para crear la primera", async () => {
    mocked.templates.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<PlantillasPage />);
    expect(await screen.findByText("No hay plantillas")).toBeInTheDocument();
    expect(screen.getByText("Crea el primer mensaje base para el contacto en frío.")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: /nueva plantilla/i });
    expect(buttons).toHaveLength(2);
    await user.click(buttons[1]);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});
