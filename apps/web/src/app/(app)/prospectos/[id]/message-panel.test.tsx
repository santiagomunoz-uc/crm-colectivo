import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountDetail, GeneratedMessage, MessageTemplate } from "@/lib/types";
import { SM, accountDetail } from "@/test/fixtures";

const mockTemplates: { templates: MessageTemplate[]; loading: boolean } = { templates: [], loading: false };
jest.mock("@/hooks/use-catalogs", () => ({
  useTemplates: () => mockTemplates,
  useCurrentMember: () => ({ member: jest.requireActual("@/test/fixtures").SM, userId: null, email: null }),
}));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return { ...actual, api: { generateMessage: jest.fn(), createActivity: jest.fn(), changeAccountStatus: jest.fn(), aiEngine: jest.fn() } };
});

import { fillTemplate, MessagePanel } from "./message-panel";
import { toast } from "sonner";
import { AiJobError, api, ApiError } from "@/lib/api";

const mocked = api as unknown as Record<string, jest.Mock>;

const T_ES: MessageTemplate = {
  id: "t-es",
  name: "Empresa de software · español",
  language: "es",
  audience: "software",
  body: "Hola, [nombre]. Vi que [empresa] ganó [proyecto].",
};
const T_EN: MessageTemplate = {
  id: "t-en",
  name: "Taller o fabricante · inglés",
  language: "en",
  audience: "taller",
  body: "Hi [name], I saw that [company] was recently awarded [project].",
};
const T_DE: MessageTemplate = {
  id: "t-de",
  name: "Taller · alemán",
  language: "de",
  audience: "taller",
  body: "Hallo [nombre], die [Firma] / [UNTERNEHMEN] hat [Projekt] gewonnen.",
};
const T_OPEN: MessageTemplate = {
  id: "t-open",
  name: "Proyecto abierto · español",
  language: "es",
  audience: "proyecto_abierto",
  body: "Hola, [nombre]. Leí que necesitas [resultado].",
};

describe("fillTemplate", () => {
  const acc = { name: "Metalmecánica Andina SAS", recent_award: "Planta de Tocancipá" };

  it("reemplaza [empresa]/[company]/[firma]/[unternehmen] sin importar mayúsculas", () => {
    expect(fillTemplate("[empresa] [Company] [FIRMA] [unternehmen]", acc)).toBe(
      "Metalmecánica Andina SAS Metalmecánica Andina SAS Metalmecánica Andina SAS Metalmecánica Andina SAS",
    );
  });

  it("reemplaza [proyecto]/[project]/[projekt] solo si hay recent_award", () => {
    expect(fillTemplate("[proyecto] · [Project] · [projekt]", acc)).toBe(
      "Planta de Tocancipá · Planta de Tocancipá · Planta de Tocancipá",
    );
    expect(fillTemplate("ganó [proyecto] en [empresa]", { name: "X", recent_award: null })).toBe("ganó [proyecto] en X");
    expect(fillTemplate("[project]", { name: "X", recent_award: "" })).toBe("[project]");
  });

  it("deja [nombre]/[name] y otros marcadores intactos", () => {
    expect(fillTemplate("Hola, [nombre] / [name] — [resultado] [plazo]", acc)).toBe(
      "Hola, [nombre] / [name] — [resultado] [plazo]",
    );
  });

  it("todas las apariciones, no solo la primera", () => {
    expect(fillTemplate("[empresa], sí, [empresa]", { name: "Ñ", recent_award: null })).toBe("Ñ, sí, Ñ");
  });

  it("el nombre se inserta literal aunque traiga patrones especiales de replace ($&, $1, $$)", () => {
    expect(fillTemplate("Hola [empresa]", { name: "Acme $& Hijos", recent_award: "Lote $1 y $$" })).toBe("Hola Acme $& Hijos");
    expect(fillTemplate("[proyecto]", { name: "A", recent_award: "Lote $1 y $$" })).toBe("Lote $1 y $$");
  });
});

describe("<MessagePanel />", () => {
  beforeEach(() => {
    mockTemplates.templates = [T_OPEN, T_EN, T_ES, T_DE];
    mockTemplates.loading = false;
    (toast.success as jest.Mock).mockClear();
  });

  const textArea = () => screen.getByLabelText("Texto del mensaje") as HTMLTextAreaElement;
  /** El modo por defecto es "Generar con IA": estas pruebas son de la pestaña de plantilla manual. */
  const openManual = async (user = userEvent.setup()) => {
    await user.click(screen.getByRole("tab", { name: /plantilla manual/i }));
    expect(screen.getByRole("tab", { name: /plantilla manual/i })).toHaveAttribute("aria-selected", "true");
  };

  it("elige la plantilla del idioma de la cuenta (no la de proyecto abierto) y la rellena", async () => {
    render(<MessagePanel account={accountDetail({ language: "es" })} />);
    await openManual();
    await waitFor(() => expect(textArea().value).toBe("Hola, [nombre]. Vi que Metalmecánica Andina SAS ganó Planta de Tocancipá."));
    expect(screen.getByText("Completa [nombre] antes de enviarlo.")).toBeInTheDocument();
    expect(screen.getByText(/Nada se envía automáticamente/)).toBeInTheDocument();
  });

  it("una cuenta de proyecto abierto usa la plantilla de proyecto abierto", async () => {
    render(<MessagePanel account={accountDetail({ kind: "proyecto_abierto", language: "es" })} />);
    await openManual();
    await waitFor(() => expect(textArea().value).toBe("Hola, [nombre]. Leí que necesitas [resultado]."));
  });

  it("al cambiar de plantilla se rellena con la nueva; sin recent_award [project] queda", async () => {
    const user = userEvent.setup();
    render(<MessagePanel account={accountDetail({ language: "en", recent_award: null })} />);
    await openManual(user);
    await waitFor(() => expect(textArea().value).toContain("Metalmecánica Andina SAS was recently awarded [project]"));
    await user.selectOptions(screen.getByLabelText("Plantilla"), "t-de");
    expect(textArea().value).toBe("Hallo [nombre], die Metalmecánica Andina SAS / Metalmecánica Andina SAS hat [Projekt] gewonnen.");
  });

  it("nada se envía solo: no hay fetch; mailto lleva asunto y cuerpo; Copiar usa el portapapeles", async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;
    const user = userEvent.setup(); // user-event instala su propio portapapeles: se reemplaza después
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    render(<MessagePanel account={accountDetail({ language: "es" })} />);
    await openManual(user);
    await waitFor(() => expect(textArea().value).not.toBe(""));

    const mail = screen.getByRole("button", { name: /abrir correo/i });
    const href = mail.getAttribute("href")!;
    expect(href.startsWith("mailto:compras@andina.test?subject=")).toBe(true);
    expect(decodeURIComponent(href.split("&body=")[1])).toBe(textArea().value);

    await user.click(screen.getByRole("button", { name: /copiar/i }));
    expect(writeText).toHaveBeenCalledWith(textArea().value);
    expect(toast.success).toHaveBeenCalledWith("Mensaje copiado");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocked.generateMessage).not.toHaveBeenCalled(); // la IA solo corre al pulsar "Generar mensaje"
  });

  it("sin correo de cuenta usa el de un contacto; sin ninguno no hay botón de correo", async () => {
    const { unmount } = render(<MessagePanel account={accountDetail({ email: null })} />);
    await openManual();
    expect(screen.getByRole("button", { name: /abrir correo/i }).getAttribute("href")).toMatch(/^mailto:ana@andina\.test/);
    unmount();
    render(<MessagePanel account={accountDetail({ email: null, contacts: [] })} />);
    await openManual();
    expect(screen.queryByRole("button", { name: /abrir correo/i })).not.toBeInTheDocument();
  });

  it("sin plantillas muestra el aviso y Copiar queda deshabilitado", async () => {
    mockTemplates.templates = [];
    render(<MessagePanel account={accountDetail() as AccountDetail} />);
    await openManual();
    expect(screen.getByRole("option", { name: "No hay plantillas" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /copiar/i })).toBeDisabled();
  });
});

describe("<MessagePanel /> · Generar con IA", () => {
  const GENERATED: GeneratedMessage = {
    subject: "Mantenimiento de la flota de Metalmecánica Andina",
    body: "Hola, [nombre]. Vi que Metalmecánica Andina SAS ganó Planta de Tocancipá. ¿Le sirve un diagnóstico gratis de 30 min?",
    language: "es",
    channel: "correo",
    step: "seguimiento_1",
    missing: ["[nombre]"],
    model: "claude-opus-5-5",
  };

  beforeEach(() => {
    mockTemplates.templates = [T_OPEN, T_EN, T_ES, T_DE];
    mockTemplates.loading = false;
    Object.values(mocked).forEach((m) => m.mockReset());
    (toast.success as jest.Mock).mockClear();
    mocked.generateMessage.mockResolvedValue(GENERATED);
    mocked.createActivity.mockResolvedValue({ id: "act-1" });
    mocked.changeAccountStatus.mockResolvedValue({ id: "acc-1", status: "contactado" });
  });

  const generateButton = () => screen.getByRole("button", { name: "Generar mensaje" });
  const body = () => screen.getByLabelText("Cuerpo del mensaje") as HTMLTextAreaElement;

  it("es el modo por defecto y nada se pide hasta pulsar Generar", () => {
    render(<MessagePanel account={accountDetail()} />);
    expect(screen.getByRole("tab", { name: /generar con ia/i })).toHaveAttribute("aria-selected", "true");
    expect(generateButton()).toBeEnabled();
    expect(mocked.generateMessage).not.toHaveBeenCalled();
  });

  it.each([
    ["frio", "primer_contacto"],
    ["contactado", "seguimiento_1"],
    ["seguimiento_1", "seguimiento_2"],
  ] as const)("estado %s → paso %s; canal e idioma salen de la cuenta", async (status, step) => {
    const user = userEvent.setup();
    render(<MessagePanel account={accountDetail({ status, channel: "whatsapp", language: "en" })} />);
    expect(screen.getByLabelText("Paso")).toHaveValue(step);
    await user.click(generateButton());
    expect(mocked.generateMessage).toHaveBeenCalledWith({ account_id: "acc-1", step, channel: "whatsapp", language: "en" }, expect.any(AbortSignal), expect.any(Function));
  });

  it("sin canal ni idioma usa correo y español; plantilla guía filtrada por idioma e instrucciones con contador", async () => {
    const user = userEvent.setup();
    render(<MessagePanel account={accountDetail({ status: "frio", channel: null, language: null })} />);
    expect(screen.getByLabelText("Canal")).toHaveValue("correo");
    expect(screen.getByLabelText("Idioma")).toHaveValue("es");
    const guide = screen.getByLabelText("Plantilla guía");
    const names = within(guide).getAllByRole("option").map((o) => o.textContent);
    expect(names).toEqual(["Sin plantilla (opcional)", "Proyecto abierto · español · Proyecto abierto", "Empresa de software · español · Software"]);
    await user.selectOptions(guide, "t-es");
    // al cambiar a alemán la plantilla en español deja de ser válida
    await user.selectOptions(screen.getByLabelText("Idioma"), "de");
    expect(screen.getByLabelText("Plantilla guía")).toHaveValue("");
    await user.selectOptions(screen.getByLabelText("Plantilla guía"), "t-de");
    await user.type(screen.getByLabelText("Instrucciones extra (opcional)"), "  Tono formal  ");
    expect(screen.getByText("15/500")).toBeInTheDocument();
    await user.click(generateButton());
    expect(mocked.generateMessage).toHaveBeenCalledWith(
      {
      account_id: "acc-1",
      step: "primer_contacto",
      channel: "correo",
      language: "de",
      template_id: "t-de",
      instructions: "Tono formal",
      },
      expect.any(AbortSignal),
      expect.any(Function),
    );
  });

  it("muestra 'Generando…' en una región polite y luego el resultado editable con asunto, avisos y regla del país", async () => {
    const user = userEvent.setup();
    let resolve!: (v: GeneratedMessage) => void;
    mocked.generateMessage.mockReturnValue(new Promise<GeneratedMessage>((r) => (resolve = r)));
    render(<MessagePanel account={accountDetail()} />);
    await user.click(generateButton());
    const live = screen.getByRole("status");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("Generando…");
    expect(generateButton()).toHaveAttribute("aria-busy", "true");
    expect(generateButton()).toBeDisabled();
    resolve(GENERATED);

    expect(await screen.findByText(/Generado con IA · revisa antes de enviar/)).toBeInTheDocument();
    expect(live).toHaveTextContent("Mensaje listo para revisar");
    expect(screen.getByLabelText("Asunto")).toHaveValue(GENERATED.subject);
    expect(body().value).toBe(GENERATED.body);
    expect(screen.getByText(/19 palabras · máx\. 140 para correo/)).toBeInTheDocument();
    const pending = screen.getByTestId("pending-placeholders");
    expect(pending).toHaveTextContent("Completa antes de enviar:");
    expect(within(pending).getByText("[nombre]").tagName).toBe("MARK");
    expect(screen.getByText("Colombia:")).toBeInTheDocument();
    expect(screen.getByText(/Guía comercial, no asesoría legal/)).toBeInTheDocument();

    // al completar el marcador el aviso desaparece
    await user.clear(body());
    await user.type(body(), "Hola, Ana. Texto final.");
    expect(screen.queryByTestId("pending-placeholders")).not.toBeInTheDocument();
    const mail = screen.getByRole("button", { name: /abrir en correo/i }).getAttribute("href")!;
    expect(mail.startsWith("mailto:compras@andina.test?subject=")).toBe(true);
    expect(decodeURIComponent(mail.split("&body=")[1])).toBe("Hola, Ana. Texto final.");
  });

  it("canal distinto de correo: sin asunto y límite de 90 palabras", async () => {
    const user = userEvent.setup();
    mocked.generateMessage.mockResolvedValue({ ...GENERATED, subject: null, channel: "whatsapp", missing: [] });
    render(<MessagePanel account={accountDetail({ channel: "whatsapp" })} />);
    await user.click(generateButton());
    await screen.findByLabelText("Cuerpo del mensaje");
    expect(screen.queryByLabelText("Asunto")).not.toBeInTheDocument();
    expect(screen.getByText(/máx\. 90 para whatsapp/)).toBeInTheDocument();
  });

  it("503: explica que falta ANTHROPIC_API_KEY y deja usar la plantilla manual", async () => {
    const user = userEvent.setup();
    mocked.generateMessage.mockRejectedValue(new ApiError(503, "El generador con IA no está configurado"));
    render(<MessagePanel account={accountDetail()} />);
    await user.click(generateButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("El generador con IA no está configurado.");
    expect(alert).toHaveTextContent("ANTHROPIC_API_KEY");
    await user.click(within(alert).getByRole("button", { name: /usar plantilla manual/i }));
    expect(screen.getByRole("tab", { name: /plantilla manual/i })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect((screen.getByLabelText("Texto del mensaje") as HTMLTextAreaElement).value).toContain("Metalmecánica Andina SAS"));
    expect(screen.getByRole("button", { name: /copiar/i })).toBeEnabled();
  });

  it.each([
    [429, "Demasiadas solicitudes; espera un minuto"],
    [502, "No se pudo generar el mensaje; intenta de nuevo"],
  ])("%i: muestra el mensaje de la API tal cual", async (status, message) => {
    const user = userEvent.setup();
    mocked.generateMessage.mockRejectedValue(new ApiError(status, message));
    render(<MessagePanel account={accountDetail()} />);
    await user.click(generateButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByText(/ANTHROPIC_API_KEY/)).not.toBeInTheDocument();
  });

  it("Regenerar vuelve a pedir con los mismos datos y reemplaza el texto", async () => {
    const user = userEvent.setup();
    render(<MessagePanel account={accountDetail()} />);
    await user.click(generateButton());
    await screen.findByLabelText("Cuerpo del mensaje");
    mocked.generateMessage.mockResolvedValue({ ...GENERATED, body: "Segunda versión, [nombre]." });
    await user.click(screen.getByRole("button", { name: /regenerar/i }));
    await waitFor(() => expect(body().value).toBe("Segunda versión, [nombre]."));
    expect(mocked.generateMessage).toHaveBeenCalledTimes(2);
    expect(mocked.generateMessage.mock.calls[1][0]).toEqual(mocked.generateMessage.mock.calls[0][0]);
  });

  it("Registrar como enviado crea la actividad 'mensaje' (máx. 280 caracteres) sin cambiar el estado", async () => {
    const user = userEvent.setup();
    const long = "Hola, Ana. " + "x".repeat(400);
    mocked.generateMessage.mockResolvedValue({ ...GENERATED, body: long });
    const onChanged = jest.fn();
    render(<MessagePanel account={accountDetail({ status: "contactado" })} onChanged={onChanged} />);
    await user.click(generateButton());
    await user.click(await screen.findByRole("button", { name: "Registrar como enviado" }));
    expect(mocked.createActivity).toHaveBeenCalledWith({
      account_id: "acc-1",
      member_id: SM.id,
      type: "mensaje",
      channel: "correo",
      summary: long.slice(0, 280),
    });
    expect(toast.success).toHaveBeenCalledWith("Mensaje registrado en la actividad");
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(mocked.changeAccountStatus).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Registrado" })).toBeDisabled();
    expect(screen.queryByText(/Recuerda mover el estado a Contactado/)).not.toBeInTheDocument();
  });

  it("en frío, tras registrar recuerda mover a Contactado y el botón usa el endpoint de estado", async () => {
    const user = userEvent.setup();
    const onChanged = jest.fn();
    render(<MessagePanel account={accountDetail({ status: "frio" })} onChanged={onChanged} />);
    await user.click(generateButton());
    await user.click(await screen.findByRole("button", { name: "Registrar como enviado" }));
    expect(await screen.findByText(/Recuerda mover el estado a Contactado/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mover a Contactado" }));
    expect(mocked.changeAccountStatus).toHaveBeenCalledWith("acc-1", { status: "contactado", member_id: SM.id });
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it("WhatsApp: solo con teléfono; quita lo que no es dígito y antepone 57 a celulares colombianos", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<MessagePanel account={accountDetail({ phone: "300 123-4567" })} />);
    await user.click(generateButton());
    const href = (await screen.findByRole("button", { name: /abrir en whatsapp/i })).getAttribute("href")!;
    expect(href.startsWith("https://wa.me/573001234567?text=")).toBe(true);
    expect(decodeURIComponent(href.split("?text=")[1])).toBe(GENERATED.body);
    unmount();

    // teléfono del contacto con indicativo internacional
    const contact = accountDetail().contacts[0];
    const r2 = render(<MessagePanel account={accountDetail({ phone: null, country: "Estados Unidos", contacts: [{ ...contact, phone: "+1 (555) 123-4567" }] })} />);
    await user.click(screen.getByRole("button", { name: "Generar mensaje" }));
    expect((await screen.findByRole("button", { name: /abrir en whatsapp/i })).getAttribute("href")).toMatch(/^https:\/\/wa\.me\/15551234567\?text=/);
    r2.unmount();

    render(<MessagePanel account={accountDetail({ phone: null })} />);
    await user.click(screen.getByRole("button", { name: "Generar mensaje" }));
    await screen.findByLabelText("Cuerpo del mensaje");
    expect(screen.queryByRole("button", { name: /abrir en whatsapp/i })).not.toBeInTheDocument();
  });
});

describe("<MessagePanel /> · motor CLI (trabajo en cola)", () => {
  const GENERATED: GeneratedMessage = {
    subject: null,
    body: "Hola, [nombre]. Texto del worker.",
    language: "es",
    channel: "whatsapp",
    step: "primer_contacto",
    missing: ["[nombre]"],
    model: "claude",
  };
  type OnStatus = (s: "pendiente" | "en_proceso") => void;

  beforeEach(() => {
    mockTemplates.templates = [T_ES];
    Object.values(mocked).forEach((m) => m.mockReset());
    mocked.aiEngine.mockResolvedValue({ engine: "cli", online: true, workers: [{ id: "w", engine: "claude", host: "pc-santiago", last_seen_at: new Date().toISOString() }] });
  });

  const generateButton = () => screen.getByRole("button", { name: "Generar mensaje" });

  it("muestra el motor en línea y los estados en cola → en proceso → listo en la región viva", async () => {
    const user = userEvent.setup();
    let onStatus!: OnStatus;
    let resolve!: (v: GeneratedMessage) => void;
    mocked.generateMessage.mockImplementation(
      (_b: unknown, _s: AbortSignal, cb: OnStatus) =>
        new Promise<GeneratedMessage>((r) => {
          onStatus = cb;
          resolve = r;
        }),
    );
    render(<MessagePanel account={accountDetail({ channel: "whatsapp" })} />);
    expect(await screen.findByTestId("ai-engine-status")).toHaveTextContent("Motor: Claude Code en pc-santiago · en línea");
    await user.click(generateButton());
    const live = screen.getByRole("status");
    act(() => onStatus("pendiente"));
    expect(live).toHaveTextContent("En cola: esperando al worker…");
    act(() => onStatus("en_proceso"));
    expect(live).toHaveTextContent("La IA está trabajando en el PC del colectivo…");
    // el cronómetro está fuera de la región viva
    expect(screen.getByText(/Tiempo: 0:0\d/)).toBeInTheDocument();
    expect(live).not.toHaveTextContent("Tiempo");
    act(() => resolve(GENERATED));
    expect(await screen.findByLabelText("Cuerpo del mensaje")).toHaveValue(GENERATED.body);
    expect(live).toHaveTextContent("Mensaje listo para revisar");
  });

  it("motor apagado: avisa pero deja generar", async () => {
    const user = userEvent.setup();
    mocked.aiEngine.mockResolvedValue({ engine: "cli", online: false, workers: [] });
    mocked.generateMessage.mockResolvedValue(GENERATED);
    render(<MessagePanel account={accountDetail()} />);
    expect(await screen.findByText(/El motor de IA está apagado: alguien del colectivo debe encender el worker en su PC \(npm run worker\)\./)).toBeInTheDocument();
    expect(generateButton()).toBeEnabled();
    await user.click(generateButton());
    expect(mocked.generateMessage).toHaveBeenCalledTimes(1);
  });

  it("Cancelar deja de esperar (aborta la señal) y explica que el worker puede terminarlo", async () => {
    const user = userEvent.setup();
    let seen: AbortSignal | undefined;
    mocked.generateMessage.mockImplementation(
      (_b: unknown, signal: AbortSignal, cb: OnStatus) =>
        new Promise((_r, reject) => {
          seen = signal;
          cb("pendiente");
          signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }),
    );
    render(<MessagePanel account={accountDetail()} />);
    await user.click(generateButton());
    expect(screen.getByText(/el worker puede terminarlo igual/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Cancelar$/ }));
    expect(seen?.aborted).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent("Dejaste de esperar el mensaje");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(generateButton()).toBeEnabled();
  });

  it.each([
    ["vencido", "El motor de IA no respondió. Revisa que el worker esté encendido."],
    ["error", "La IA devolvió una respuesta que no se pudo leer; intenta de nuevo"],
  ] as const)("trabajo %s: mensaje tal cual e «Intentar de nuevo» repite", async (status, message) => {
    const user = userEvent.setup();
    mocked.generateMessage.mockRejectedValueOnce(new AiJobError(status, message)).mockResolvedValueOnce(GENERATED);
    render(<MessagePanel account={accountDetail()} />);
    await user.click(generateButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(alert).not.toHaveTextContent("ANTHROPIC_API_KEY");
    await user.click(within(alert).getByRole("button", { name: /Intentar de nuevo/ }));
    expect(await screen.findByLabelText("Cuerpo del mensaje")).toHaveValue(GENERATED.body);
    expect(mocked.generateMessage).toHaveBeenCalledTimes(2);
    expect(mocked.generateMessage.mock.calls[1][0]).toEqual(mocked.generateMessage.mock.calls[0][0]);
  });

  it("la pestaña de plantilla manual no consulta el motor; al volver a IA sí", async () => {
    const user = userEvent.setup();
    render(<MessagePanel account={accountDetail()} />);
    await waitFor(() => expect(mocked.aiEngine).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("tab", { name: /plantilla manual/i }));
    await user.click(screen.getByRole("tab", { name: /generar con ia/i }));
    await waitFor(() => expect(mocked.aiEngine).toHaveBeenCalledTimes(2));
  });
});
