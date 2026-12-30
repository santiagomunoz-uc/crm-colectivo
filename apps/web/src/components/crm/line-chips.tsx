"use client";

import { useServiceLines } from "@/hooks/use-catalogs";
import { useFieldContext } from "@/components/ui/field-context";
import { fillColorFor, textColorFor } from "@/lib/labels";
import { cn } from "@/lib/utils";

/**
 * Chips de líneas de servicio.
 * - `default`: fondo tintado del color de la línea + texto oscurecido (≥ 4.5:1).
 * - `onDark`: para fondos oscuros (navy): chip `bg-white/90 text-navy` con un punto de color.
 */
export function LineChips({
  ids,
  className,
  variant = "default",
}: {
  ids: number[] | null | undefined;
  className?: string;
  variant?: "default" | "onDark";
}) {
  const { lines } = useServiceLines();
  if (!ids || ids.length === 0)
    return <span className={variant === "onDark" ? "text-white/70" : "text-muted-foreground"}>—</span>;
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {ids.map((id) => {
        const line = lines.find((l) => l.id === id);
        const color = line?.color ?? "#6B7A99";
        const name = line?.name ?? `Línea ${id}`;
        if (variant === "onDark") {
          return (
            <span
              key={id}
              data-variant="onDark"
              className="inline-flex items-center gap-1 rounded bg-white/90 px-1.5 py-0.5 text-xs font-medium leading-4 text-navy"
              title={line?.name}
            >
              <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
              {name}
            </span>
          );
        }
        return (
          <span
            key={id}
            className="rounded px-1.5 py-0.5 text-xs font-medium leading-4"
            style={{ backgroundColor: `${color}1F`, color: textColorFor(color) }}
            title={line?.name}
          >
            {name}
          </span>
        );
      })}
    </span>
  );
}

/**
 * Selector múltiple de líneas de servicio con chips conmutables.
 * Es un `role="group"` etiquetado por el `<label>` del Field que lo envuelve, o por `aria-label`.
 */
export function LineMultiSelect({
  value,
  onChange,
  "aria-label": ariaLabel,
}: {
  value: number[];
  onChange: (ids: number[]) => void;
  "aria-label"?: string;
}) {
  const { lines } = useServiceLines();
  const field = useFieldContext();
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : field?.labelId}
      aria-describedby={field?.describedBy}
      className="flex flex-wrap gap-1.5"
    >
      {lines.map((l) => {
        const active = value.includes(l.id);
        const fill = fillColorFor(l.color);
        return (
          <button
            key={l.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(active ? value.filter((v) => v !== l.id) : [...value, l.id].sort((a, b) => a - b))}
            className={cn(
              "cursor-pointer rounded-md border px-2 py-1 text-xs font-medium transition-colors pointer-coarse:min-h-11",
              active ? "text-white" : "bg-background text-foreground hover:bg-muted",
            )}
            style={active ? { backgroundColor: fill, borderColor: fill } : { borderColor: `${l.color}66` }}
          >
            {l.name}
          </button>
        );
      })}
    </div>
  );
}
