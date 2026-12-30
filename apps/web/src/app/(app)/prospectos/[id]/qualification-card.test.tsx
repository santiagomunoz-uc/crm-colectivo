import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { accountDetail } from "@/test/fixtures";
import type { Qualification } from "@/lib/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return { ...actual, api: { verifyAccount: jest.fn() } };
});

import { api } from "@/lib/api";
import { QualificationCard } from "./qualification-card";

const verify = (api as unknown as { verifyAccount: jest.Mock }).verifyAccount;

const Q: Qualification = {
  score: 3,
  ready: false,
  checks: [
    { key: "senal", label: "Señal de compra", ok: true },
    { key: "linea", label: "Encaja con una línea", ok: true },
    { key: "canal", label: "Sabemos cómo contactarlo", ok: true },
    { key: "responsable", label: "Tiene responsable", ok: false },
    { key: "oferta", label: "Sabemos qué ofrecerle", ok: false },
    { key: "decisor", label: "Sabemos quién decide", ok: false },
  ],
};

beforeAll(() => {
  jest.useFakeTimers({ doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "queueMicrotask", "nextTick", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback", "performance", "hrtime"] });
  jest.setSystemTime(new Date("2026-12-22T15:00:00Z"));
});
afterAll(() => jest.useRealTimers());

describe("QualificationCard", () => {
  it("puntaje, faltantes, chequeos con texto, conflicto, regla del país y enlace de origen", () => {
    render(
      <QualificationCard
        account={accountDetail({
          qualification: Q,
          conflict: true,
          conflict_note: "Cliente del empleador",
          country: "Alemania",
          source: "TED",
          source_url: "ted.europa.eu/notice/123",
        })}
        onChanged={jest.fn()}
      />,
    );
    expect(screen.getByText("3/6")).toBeInTheDocument();
    expect(screen.getByText("Falta: tiene responsable, sabemos qué ofrecerle")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Chequeos de calificación" });
    expect(list).toHaveTextContent("Cumple:Señal de compra");
    expect(list).toHaveTextContent("No cumple:Sabemos quién decide");
    expect(screen.getByText("Conflicto de interés: no se contacta")).toBeInTheDocument();
    expect(screen.getByText("Cliente del empleador")).toBeInTheDocument();
    expect(screen.getByTestId("outreach-rule")).toHaveTextContent("Formulario o carta. Correo sin permiso previo restringido.");
    const link = screen.getByRole("link", { name: /Ver registro de origen \(TED\)/ });
    expect(link).toHaveAttribute("href", "https://ted.europa.eu/notice/123");
    expect(link).toHaveAttribute("target", "_blank");
    // empresa: sin botón de verificación
    expect(screen.queryByRole("button", { name: /Sigue abierto/ })).not.toBeInTheDocument();
  });

  it("listo para contactar; sin calificación de la API se calcula aquí", () => {
    render(<QualificationCard account={accountDetail({ offer: "Plan de mantenimiento", country: "Japón" })} onChanged={jest.fn()} />);
    expect(screen.getByText("Listo para contactar")).toBeInTheDocument();
    expect(screen.getByText("6/6")).toBeInTheDocument();
    expect(screen.queryByTestId("outreach-rule")).not.toBeInTheDocument();
  });

  it("proyecto abierto: «Sigue abierto» verifica y muestra hace cuántos días", async () => {
    const user = userEvent.setup();
    const onChanged = jest.fn();
    verify.mockResolvedValue({});
    render(
      <QualificationCard
        account={accountDetail({ kind: "proyecto_abierto", verified_at: "2026-12-17T15:00:00Z", qualification: Q })}
        onChanged={onChanged}
      />,
    );
    expect(screen.getByText("Verificado hace 5 días")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Sigue abierto/ }));
    expect(verify).toHaveBeenCalledWith("acc-1");
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});
