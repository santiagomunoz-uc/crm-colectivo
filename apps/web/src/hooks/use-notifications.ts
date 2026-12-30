"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { AppNotification } from "@/lib/types";

/** Cada cuánto se consulta `GET /api/notifications` con la pestaña visible. */
export const NOTIFICATIONS_POLL_MS = 60_000;
/**
 * Un `ia_*` más nuevo que esto, con la página visible, no se anuncia con aviso: casi seguro lo creó la pantalla que acaba
 * de mostrar el resultado (la API crea la notificación igual, para quien se fue de la página).
 */
export const AI_TOAST_GRACE_MS = 10_000;
export const DESKTOP_PREF_KEY = "crm.notificaciones.escritorio";

export type DesktopPermission = NotificationPermission | "unsupported";

function pageVisible() {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function desktopSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}

function readDesktopPref(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(DESKTOP_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

function writeDesktopPref(on: boolean) {
  try {
    if (on) window.localStorage.setItem(DESKTOP_PREF_KEY, "1");
    else window.localStorage.removeItem(DESKTOP_PREF_KEY);
  } catch {
    /* modo privado: la preferencia dura lo que la pestaña */
  }
}

/** ¿Se anuncia con aviso (toast)? No para `ia_*` recién creadas con la página a la vista. */
export function shouldToast(n: AppNotification, now = Date.now(), visible = pageVisible()): boolean {
  if (!n.kind.startsWith("ia_")) return true;
  const age = now - new Date(n.created_at).getTime();
  return !(visible && age >= 0 && age < AI_TOAST_GRACE_MS);
}

export interface NotificationsState {
  items: AppNotification[];
  unread: number;
  loaded: boolean;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  desktop: {
    permission: DesktopPermission;
    enabled: boolean;
    /** Activa (pide permiso solo aquí, tras el clic) o desactiva los avisos de escritorio. */
    toggle: () => Promise<void>;
  };
}

/**
 * Notificaciones del integrante: al montar, cada 60 s con la pestaña visible (u oculta, si activó los avisos de escritorio)
 * y al volver a ella.
 * Si el contador de sin leer sube (no en la primera carga) muestra un aviso con la más nueva y, con la pestaña oculta y los
 * avisos de escritorio activados, una notificación del navegador. `onOpen(link)` navega al tocar un aviso.
 */
export function useNotifications(onOpen: (link: string) => void): NotificationsState {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [permission, setPermission] = useState<DesktopPermission>("unsupported");
  const [enabled, setEnabled] = useState(false);

  const prevUnread = useRef<number | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const enabledRef = useRef(false);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);
  const inFlight = useRef(false);

  useEffect(() => {
    // Solo en el navegador (evita diferencias de hidratación).
    const supported = desktopSupported();
    setPermission(supported ? Notification.permission : "unsupported");
    const on = supported && Notification.permission === "granted" && readDesktopPref();
    enabledRef.current = on;
    setEnabled(on);
  }, []);

  const announce = useCallback((fresh: AppNotification[], newest: AppNotification | undefined) => {
    if (newest && shouldToast(newest)) {
      const link = newest.link;
      toast(newest.title, {
        description: newest.body ?? undefined,
        action: link ? { label: "Ver", onClick: () => onOpenRef.current(link) } : undefined,
      });
    }
    if (!pageVisible() && enabledRef.current && desktopSupported() && Notification.permission === "granted") {
      for (const n of fresh.slice(0, 3)) {
        try {
          const desk = new Notification(n.title, { body: n.body ?? undefined, tag: n.id });
          desk.onclick = () => {
            window.focus();
            if (n.link) onOpenRef.current(n.link);
            desk.close();
          };
        } catch {
          /* algunos navegadores solo permiten notificaciones desde un service worker */
        }
      }
    }
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const data = await api.notifications();
      const list = data?.items ?? [];
      const count = data?.unread ?? 0;
      const first = prevUnread.current === null;
      const fresh = list.filter((n) => !n.read_at && !seen.current.has(n.id));
      for (const n of list) seen.current.add(n.id);
      if (!first && count > (prevUnread.current ?? 0)) announce(fresh, list.find((n) => !n.read_at));
      prevUnread.current = count;
      setItems(list);
      setUnread(count);
      setLoaded(true);
    } catch {
      /* sin red o sesión vencida: se reintenta en el próximo ciclo (401 ya redirige en api.ts) */
    } finally {
      inFlight.current = false;
    }
  }, [announce]);

  useEffect(() => {
    void refresh();
    // Con la pestaña oculta solo se sigue consultando si el integrante activó los avisos de escritorio (para eso son).
    const timer = setInterval(() => {
      if (pageVisible() || enabledRef.current) void refresh();
    }, NOTIFICATIONS_POLL_MS);
    const onVisible = () => {
      if (pageVisible()) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refresh]);

  const markRead = useCallback(
    async (id: string) => {
      const target = items.find((n) => n.id === id);
      if (!target || target.read_at) return;
      const now = new Date().toISOString();
      setItems((list) => list.map((n) => (n.id === id ? { ...n, read_at: now } : n)));
      setUnread((u) => {
        const next = Math.max(0, u - 1);
        prevUnread.current = next;
        return next;
      });
      try {
        await api.readNotification(id);
      } catch {
        void refresh();
      }
    },
    [items, refresh],
  );

  const markAllRead = useCallback(async () => {
    const now = new Date().toISOString();
    setItems((list) => list.map((n) => (n.read_at ? n : { ...n, read_at: now })));
    setUnread(0);
    prevUnread.current = 0;
    try {
      await api.readAllNotifications();
    } catch {
      toast.error("No se pudieron marcar como leídas; intenta de nuevo.");
      void refresh();
    }
  }, [refresh]);

  const toggle = useCallback(async () => {
    if (!desktopSupported()) return;
    if (enabledRef.current) {
      enabledRef.current = false;
      setEnabled(false);
      writeDesktopPref(false);
      return;
    }
    let perm = Notification.permission;
    if (perm === "default") {
      try {
        perm = await Notification.requestPermission();
      } catch {
        perm = Notification.permission;
      }
    }
    setPermission(perm);
    const on = perm === "granted";
    enabledRef.current = on;
    setEnabled(on);
    writeDesktopPref(on);
  }, []);

  return { items, unread, loaded, refresh, markRead, markAllRead, desktop: { permission, enabled, toggle } };
}
