"use client";

import { useState } from "react";
import {
  Bell,
  CalendarClock,
  CheckCheck,
  ListChecks,
  PowerOff,
  Sparkles,
  TriangleAlert,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import type { NotificationsState } from "@/hooks/use-notifications";
import { timeAgo } from "@/lib/format";
import type { AppNotification, NotificationKind } from "@/lib/types";
import { cn } from "@/lib/utils";

export const NOTIFICATION_KIND_META: Record<NotificationKind, { label: string; icon: LucideIcon; className: string }> = {
  asignado: { label: "Asignación", icon: UserPlus, className: "text-navy" },
  seguimiento: { label: "Seguimiento", icon: CalendarClock, className: "text-brand-text" },
  tarea: { label: "Tarea", icon: ListChecks, className: "text-navy" },
  ia_listo: { label: "IA lista", icon: Sparkles, className: "text-brand-text" },
  ia_error: { label: "Error de IA", icon: TriangleAlert, className: "text-destructive" },
  motor_apagado: { label: "Motor de IA apagado", icon: PowerOff, className: "text-destructive" },
};

/** "9+" a partir de 10. */
export function badgeText(unread: number): string {
  return unread > 9 ? "9+" : String(unread);
}

export function bellLabel(unread: number): string {
  return `Notificaciones, ${unread} sin leer`;
}

export const EMPTY_TEXT = "No tienes notificaciones";
export const DESKTOP_TOGGLE_TEXT = "Avisarme en el escritorio";
export const DESKTOP_DENIED_TEXT = "El navegador bloqueó los avisos. Actívalos en la configuración del sitio.";

function Item({ n, onSelect }: { n: AppNotification; onSelect: (n: AppNotification) => void }) {
  const meta = NOTIFICATION_KIND_META[n.kind] ?? NOTIFICATION_KIND_META.asignado;
  const Icon = meta.icon;
  const unread = !n.read_at;
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(n)}
        data-testid="notification-item"
        data-unread={unread ? "true" : "false"}
        className={cn(
          "flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring pointer-coarse:min-h-11",
          unread && "bg-muted/60",
        )}
      >
        <Icon className={cn("mt-0.5 size-4 shrink-0", meta.className)} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={cn("block text-sm leading-snug", unread ? "font-semibold text-foreground" : "text-foreground/90")}>
            {n.title}
          </span>
          {n.body && <span className="mt-0.5 block text-xs leading-snug text-muted-foreground line-clamp-2">{n.body}</span>}
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {meta.label} · {timeAgo(n.created_at)}
            {unread && <span className="sr-only"> · sin leer</span>}
          </span>
        </span>
        {unread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-strong" aria-hidden data-testid="unread-dot" />}
      </button>
    </li>
  );
}

function DesktopToggle({ desktop }: { desktop: NotificationsState["desktop"] }) {
  if (desktop.permission === "unsupported") return null;
  const denied = desktop.permission === "denied" && !desktop.enabled;
  return (
    <div className="border-t pt-2">
      <button
        type="button"
        role="switch"
        aria-checked={desktop.enabled}
        onClick={() => void desktop.toggle()}
        disabled={denied}
        className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-xs text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-70 pointer-coarse:min-h-11"
      >
        <span>{DESKTOP_TOGGLE_TEXT}</span>
        <span
          aria-hidden
          className={cn(
            "inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors",
            desktop.enabled ? "border-navy bg-navy" : "border-border bg-muted",
          )}
        >
          <span className={cn("size-3.5 rounded-full bg-white shadow transition-transform", desktop.enabled && "translate-x-4")} />
        </span>
      </button>
      <p className="px-2 text-xs text-muted-foreground">
        {denied ? DESKTOP_DENIED_TEXT : desktop.enabled ? "Activado: te avisa aunque la pestaña esté oculta." : "Desactivado."}
      </p>
    </div>
  );
}

/** Campana del encabezado: contador (número, tope "9+") y lista en un popover. */
export function NotificationBell({
  state,
  onNavigate,
  align = "end",
  className,
}: {
  state: NotificationsState;
  onNavigate: (link: string) => void;
  align?: "start" | "center" | "end";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const { items, unread, loaded } = state;

  function select(n: AppNotification) {
    void state.markRead(n.id);
    setOpen(false);
    if (n.link) onNavigate(n.link);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void state.refresh();
      }}
    >
      <PopoverTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={bellLabel(unread)}
            className={cn(
              "relative text-white/80 hover:bg-navy-light hover:text-white aria-expanded:bg-navy-light aria-expanded:text-white focus-visible:ring-sidebar-ring focus-visible:ring-offset-navy",
              className,
            )}
          />
        }
      >
        <Bell aria-hidden />
        {unread > 0 && (
          <span
            aria-hidden
            data-testid="notification-badge"
            className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-strong px-1 text-xs leading-none font-semibold text-white ring-2 ring-navy"
          >
            {badgeText(unread)}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align={align} className="w-[min(24rem,calc(100vw-1.5rem))] gap-2 p-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <PopoverTitle className="text-sm font-semibold text-navy">
            Notificaciones{unread > 0 ? ` (${unread} sin leer)` : ""}
          </PopoverTitle>
          <Button size="xs" variant="ghost" onClick={() => void state.markAllRead()} disabled={unread === 0}>
            <CheckCheck aria-hidden />
            Marcar todas como leídas
          </Button>
        </div>
        {loaded && items.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">{EMPTY_TEXT}</p>
        ) : !loaded ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">Cargando…</p>
        ) : (
          <ul aria-label="Lista de notificaciones" className="-mx-1 flex max-h-[min(60vh,26rem)] flex-col gap-0.5 overflow-y-auto px-1">
            {items.map((n) => (
              <Item key={n.id} n={n} onSelect={select} />
            ))}
          </ul>
        )}
        <DesktopToggle desktop={state.desktop} />
      </PopoverContent>
    </Popover>
  );
}
