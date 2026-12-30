"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { AiEngineInfo } from "@/lib/types";

/** Cada cuánto se vuelve a preguntar por el motor mientras la superficie de IA está visible. */
export const AI_ENGINE_REFRESH_MS = 30_000;

function pageVisible() {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

/**
 * Estado del motor de IA (`GET /api/ai/engine`): al montar y cada 30 s mientras `active` y la pestaña del navegador está visible.
 * Si falla devuelve `null` sin avisar: la API igual responde con el error real al generar o buscar.
 */
export function useAiEngine(active = true): AiEngineInfo | null {
  const [info, setInfo] = useState<AiEngineInfo | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const load = async () => {
      if (!pageVisible()) return;
      try {
        const next = await api.aiEngine();
        if (!cancelled && next) setInfo(next);
      } catch {
        /* sin estado visible */
      }
    };
    void load();
    const timer = setInterval(() => void load(), AI_ENGINE_REFRESH_MS);
    const onVisibility = () => void load();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active]);

  return info;
}
