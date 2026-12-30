"use client";

import { CircleCheck, PowerOff } from "lucide-react";
import { useAiEngine } from "@/hooks/use-ai-engine";
import { timeAgo } from "@/lib/format";
import type { AiEngineInfo, AiWorker } from "@/lib/types";
import { cn } from "@/lib/utils";

export const ENGINE_OFFLINE_TEXT = "El motor de IA está apagado: alguien del colectivo debe encender el worker en su PC (npm run worker).";

const ENGINE_LABEL: Record<string, string> = {
  claude: "Claude Code",
  gemini: "Gemini CLI",
  antigravity: "Antigravity",
  opencode: "opencode",
  "opencode-app": "OpenCode Desktop",
  "opencode-server": "servidor de OpenCode",
  custom: "CLI personalizado",
  api: "Claude API",
};

/** claude → "Claude Code", gemini → "Gemini CLI", claude+gemini (principal + respaldo) → "Claude Code + Gemini CLI", api → "Claude API" */
export function engineLabel(engine: string | null | undefined): string {
  if (!engine) return "CLI de IA";
  if (engine.includes("+")) return engine.split("+").map((e) => engineLabel(e.trim())).join(" + ");
  return ENGINE_LABEL[engine] ?? engine;
}

/** El worker visto más recientemente */
export function latestWorker(workers: AiWorker[]): AiWorker | null {
  let best: AiWorker | null = null;
  for (const w of workers) {
    if (!best || (w.last_seen_at ?? "") > (best.last_seen_at ?? "")) best = w;
  }
  return best;
}

const workerName = (w: AiWorker) => w.host || w.id;

/** Línea de estado del motor de IA para el generador de mensajes y la búsqueda. Sin datos (o si falla) no muestra nada. */
export function AiEngineStatus({ active = true, className }: { active?: boolean; className?: string }) {
  const info = useAiEngine(active);
  return info ? <AiEngineStatusView info={info} className={className} /> : null;
}

export function AiEngineStatusView({ info, className }: { info: AiEngineInfo; className?: string }) {
  const latest = latestWorker(info.workers ?? []);

  if (info.engine === "api") {
    // Sin clave la API responde 503 y la interfaz ya lo explica
    if (!info.online) return null;
    return (
      <p data-testid="ai-engine-status" className={cn("inline-flex items-center gap-1 text-xs text-muted-foreground", className)}>
        <CircleCheck className="size-3.5 text-green-700" aria-hidden /> Motor: Claude API · en línea
      </p>
    );
  }

  if (info.online) {
    return (
      <p data-testid="ai-engine-status" className={cn("inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground", className)}>
        <CircleCheck className="size-3.5 text-green-700" aria-hidden />
        Motor: {engineLabel(latest?.engine)}
        {latest ? ` en ${workerName(latest)}` : ""} · en línea
      </p>
    );
  }

  return (
    <div
      data-testid="ai-engine-status"
      className={cn("flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-950", className)}
    >
      <PowerOff className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{ENGINE_OFFLINE_TEXT}</p>
        <p className="text-xs">
          {latest
            ? `Último worker visto: ${workerName(latest)} (${engineLabel(latest.engine)}), ${timeAgo(latest.last_seen_at)}.`
            : "Ningún worker se ha conectado todavía."}{" "}
          Puedes enviar igual: el trabajo espera en la cola hasta 3 minutos a que alguien lo encienda.
        </p>
      </div>
    </div>
  );
}
