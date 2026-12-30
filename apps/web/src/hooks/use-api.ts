"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { describeError } from "@/lib/api";

export interface ApiState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
  setData: React.Dispatch<React.SetStateAction<T | undefined>>;
}

/**
 * Hook mínimo de lectura: ejecuta `fetcher` cuando cambia `key`,
 * muestra un toast si falla y expone `reload` para refrescar tras una mutación.
 * Pasa `key = null` para no cargar.
 */
export function useApi<T>(key: string | null, fetcher: () => Promise<T>): ApiState<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState<boolean>(key !== null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const seq = useRef(0);

  const run = useCallback(
    async (silent: boolean) => {
      if (key === null) return;
      const id = ++seq.current;
      if (!silent) setLoading(true);
      try {
        const result = await fetcherRef.current();
        if (id === seq.current) {
          setData(result);
          setError(null);
        }
      } catch (e) {
        if (id === seq.current) {
          setError(e);
          toast.error(describeError(e));
        }
      } finally {
        if (id === seq.current) setLoading(false);
      }
    },
    [key],
  );

  useEffect(() => {
    void run(false);
  }, [run]);

  const reload = useCallback(() => run(true), [run]);

  return { data, error, loading, reload, setData };
}

/** Los errores de mutación quedan ~10 s en pantalla (tiempo para leerlos; se pueden cerrar antes). */
export const MUTATION_ERROR_DURATION_MS = 10_000;

/** Ejecuta una mutación con toasts de éxito/error. Devuelve el resultado o `undefined` si falló. */
export async function mutate<T>(action: () => Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const result = await action();
    if (success) toast.success(success);
    return result;
  } catch (e) {
    toast.error(describeError(e), { duration: MUTATION_ERROR_DURATION_MS });
    return undefined;
  }
}
