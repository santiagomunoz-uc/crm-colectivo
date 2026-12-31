import { act, render, screen } from "@testing-library/react";
import type { AiEngineInfo } from "@/lib/types";

jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return { ...actual, api: { aiEngine: jest.fn() } };
});

import { api } from "@/lib/api";
import { AI_ENGINE_REFRESH_MS } from "@/hooks/use-ai-engine";
import { AiEngineStatus, ENGINE_OFFLINE_TEXT, engineLabel } from "./ai-engine-status";

const aiEngine = api.aiEngine as jest.Mock;
const NOW = new Date("2026-12-22T15:00:00Z");

const info = (over: Partial<AiEngineInfo> = {}): AiEngineInfo => ({
  engine: "cli",
  online: true,
  workers: [
    { id: "w-old", engine: "opencode", host: "pc-sara", last_seen_at: "2026-12-21T15:00:00Z" },
    { id: "w-1", engine: "claude", host: "pc-santiago", last_seen_at: "2026-12-22T14:59:40Z" },
  ],
  ...over,
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  aiEngine.mockReset();
});
afterEach(() => jest.useRealTimers());

async function renderStatus(props: { active?: boolean } = {}) {
  render(<AiEngineStatus {...props} />);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
}

describe("<AiEngineStatus />", () => {
  it("mapea los motores a nombres legibles", () => {
    expect(engineLabel("claude")).toBe("Claude Code");
    expect(engineLabel("opencode")).toBe("opencode");
    expect(engineLabel("custom")).toBe("CLI personalizado");
    expect(engineLabel("api")).toBe("Claude API");
    expect(engineLabel("gemini")).toBe("Gemini CLI");
    expect(engineLabel("antigravity")).toBe("Antigravity");
    expect(engineLabel("claude+antigravity")).toBe("Claude Code + Antigravity");
    expect(engineLabel("claude+opencode-app+antigravity")).toBe("Claude Code + OpenCode + Antigravity");
    expect(engineLabel("claude+gemini")).toBe("Claude Code + Gemini CLI");
    expect(engineLabel("gemini+opencode")).toBe("Gemini CLI + opencode");
    expect(engineLabel(null)).toBe("CLI de IA");
  });

  it("worker con respaldo: muestra los dos CLIs", async () => {
    aiEngine.mockResolvedValue(info({ workers: [{ id: "w-1", engine: "claude+gemini", host: "pc-santiago", last_seen_at: "2026-12-22T14:59:40Z" }] }));
    await renderStatus();
    expect(screen.getByTestId("ai-engine-status")).toHaveTextContent("Motor: Claude Code + Gemini CLI en pc-santiago · en línea");
  });

  it("en línea: texto discreto con el CLI y el PC del worker más reciente", async () => {
    aiEngine.mockResolvedValue(info());
    await renderStatus();
    expect(screen.getByTestId("ai-engine-status")).toHaveTextContent("Motor: Claude Code en pc-santiago · en línea");
    expect(screen.queryByText(ENGINE_OFFLINE_TEXT)).not.toBeInTheDocument();
  });

  it("apagado: aviso con el último worker visto y que igual se puede enviar", async () => {
    aiEngine.mockResolvedValue(
      info({ online: false, workers: [{ id: "w-1", engine: "opencode", host: "pc-sara", last_seen_at: "2026-12-22T14:48:00Z" }] }),
    );
    await renderStatus();
    const box = screen.getByTestId("ai-engine-status");
    expect(box).toHaveTextContent(ENGINE_OFFLINE_TEXT);
    expect(box).toHaveTextContent("Último worker visto: pc-sara (opencode), hace 12 min.");
    expect(box).toHaveTextContent(/Puedes enviar igual: el trabajo espera en la cola hasta 3 minutos/);
    // no es una alerta: no compite con los errores ni se anuncia al montar
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("apagado sin workers registrados", async () => {
    aiEngine.mockResolvedValue(info({ online: false, workers: [] }));
    await renderStatus();
    expect(screen.getByTestId("ai-engine-status")).toHaveTextContent("Ningún worker se ha conectado todavía.");
  });

  it("motor api: «Claude API · en línea»; sin clave no muestra nada (lo explica el 503)", async () => {
    aiEngine.mockResolvedValue(info({ engine: "api", online: true, workers: [] }));
    await renderStatus();
    expect(screen.getByTestId("ai-engine-status")).toHaveTextContent("Motor: Claude API · en línea");
  });

  it("motor api sin clave (online=false) no muestra nada", async () => {
    aiEngine.mockResolvedValue(info({ engine: "api", online: false, workers: [] }));
    await renderStatus();
    expect(aiEngine).toHaveBeenCalled();
    expect(screen.queryByTestId("ai-engine-status")).not.toBeInTheDocument();
  });

  it("si falla la consulta no muestra nada", async () => {
    aiEngine.mockRejectedValue(new Error("sin red"));
    await renderStatus();
    expect(screen.queryByTestId("ai-engine-status")).not.toBeInTheDocument();
  });

  it("se refresca cada 30 s (pasa de apagado a en línea)", async () => {
    aiEngine.mockResolvedValueOnce(info({ online: false })).mockResolvedValue(info());
    await renderStatus();
    expect(screen.getByTestId("ai-engine-status")).toHaveTextContent(ENGINE_OFFLINE_TEXT);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(AI_ENGINE_REFRESH_MS);
    });
    expect(aiEngine).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("ai-engine-status")).toHaveTextContent("en línea");
  });

  it("inactivo (pestaña oculta) no consulta", async () => {
    aiEngine.mockResolvedValue(info());
    await renderStatus({ active: false });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(AI_ENGINE_REFRESH_MS * 2);
    });
    expect(aiEngine).not.toHaveBeenCalled();
  });
});
