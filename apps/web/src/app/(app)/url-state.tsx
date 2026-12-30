"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";

/**
 * Estado de la página reflejado en la URL (enlaces profundos, atrás/adelante).
 * - Al montar lee `parse(searchParams)`.
 * - Cada cambio de estado se escribe con `router.replace(…, { scroll: false })` (con `debounceMs` opcional, p. ej. para la búsqueda).
 * - Si la URL cambia desde fuera (atrás/adelante, un enlace), el estado se vuelve a leer.
 * `parse` y `serialize` deben ser estables (definidas fuera del componente).
 * Quien la use debe quedar dentro de <Suspense> (requisito de useSearchParams en Next).
 */
export function useUrlState<T>(
  parse: (sp: URLSearchParams) => T,
  serialize: (state: T) => URLSearchParams,
  debounceMs = 0,
): [T, Dispatch<SetStateAction<T>>] {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = searchParams?.toString() ?? "";
  const [state, setState] = useState<T>(() => parse(new URLSearchParams(current)));
  const written = useRef(current);
  const fns = useRef({ parse, serialize });

  // URL → estado (cuando cambia por fuera de esta página)
  useEffect(() => {
    if (current === written.current) return;
    written.current = current;
    setState(fns.current.parse(new URLSearchParams(current)));
  }, [current]);

  // estado → URL
  useEffect(() => {
    const qs = fns.current.serialize(state).toString();
    if (qs === written.current) return;
    const write = () => {
      written.current = qs;
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    };
    if (!debounceMs) {
      write();
      return;
    }
    const t = setTimeout(write, debounceMs);
    return () => clearTimeout(t);
  }, [state, debounceMs, pathname, router]);

  return [state, setState];
}

const MOBILE_QUERY = "(max-width: 767px)";

function subscribeMobile(onChange: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener?.("change", onChange);
  return () => mql.removeEventListener?.("change", onChange);
}

/** true por debajo del breakpoint `md` (768 px). En el servidor, false. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribeMobile,
    () => (typeof window !== "undefined" && !!window.matchMedia ? window.matchMedia(MOBILE_QUERY).matches : false),
    () => false,
  );
}

/** Cuántas páginas de la app se han visitado en esta pestaña (navegación del lado del cliente). */
let visitedPages = 0;

/** Se monta una vez en el layout de la app; cuenta los cambios de ruta para saber si hay "atrás" dentro de la app. */
export function NavTracker() {
  const pathname = usePathname();
  useEffect(() => {
    visitedPages += 1;
  }, [pathname]);
  return null;
}

/** Solo para pruebas. */
export function __setVisitedPages(n: number) {
  visitedPages = n;
}

/**
 * "Volver" que respeta el historial: si se llegó desde otra página de la app usa `router.back()`
 * (conserva filtros y vista); si se abrió el enlace directo, va a `fallback`.
 */
export function useBack(fallback: string) {
  const router = useRouter();
  return useCallback(
    (e?: React.MouseEvent) => {
      if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) return; // abrir en otra pestaña
      e?.preventDefault();
      if (visitedPages > 1 && window.history.length > 1) router.back();
      else router.push(fallback);
    },
    [router, fallback],
  );
}

/** Enlace "← Volver a la lista" que usa el historial cuando existe. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  const back = useBack(href);
  return (
    <Link href={href} onClick={back} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-3.5" aria-hidden /> {children}
    </Link>
  );
}
