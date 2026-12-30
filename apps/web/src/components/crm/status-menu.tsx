"use client";

/**
 * Menú "Mover a…" genérico para tarjetas Kanban.
 *
 * Accesibilidad:
 * - `itemName` arma el nombre accesible del disparador: `Mover “{itemName}” a otro estado`.
 * - El estado actual aparece marcado (radio) y deshabilitado.
 * - Foco tras mover: el disparador acepta `ref` (React 19, ref como prop) para que quien llama
 *   lo enfoque cuando la tarjeta se vuelva a montar en otra columna. Además `onMoved(status)`
 *   se llama después de `onMove`, ya cerrado el menú, por si se prefiere un callback.
 */
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function MoveMenu<S extends string>({
  current,
  statuses,
  labels,
  colors,
  onMove,
  onMoved,
  itemName,
  ref,
}: {
  current: S;
  statuses: readonly S[];
  labels: Record<S, string>;
  colors: Record<S, string>;
  onMove: (status: S) => void;
  /** Se llama tras `onMove` con el nuevo estado (útil para devolver el foco). */
  onMoved?: (status: S) => void;
  /** Nombre del elemento (cuenta, proyecto) para el aria-label del disparador. */
  itemName?: string;
  ref?: React.Ref<HTMLButtonElement>;
}) {
  const label = itemName ? `Mover “${itemName}” a otro estado` : "Mover a otro estado";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button ref={ref} size="icon-xs" variant="ghost" aria-label={label} title="Mover a…" />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Mover a…</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={current}
            onValueChange={(v) => {
              const next = v as S;
              if (next === current) return;
              onMove(next);
              onMoved?.(next);
            }}
          >
            {statuses.map((s) => (
              <DropdownMenuRadioItem
                key={s}
                value={s}
                closeOnClick
                disabled={s === current}
                className="data-disabled:opacity-100 data-disabled:text-muted-foreground"
              >
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colors[s] }} aria-hidden />
                {labels[s]}
                {s === current && <span className="sr-only"> (estado actual)</span>}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
