import { cn } from "@/lib/utils";

/** Barra de progreso simple con color propio. `value` y `max` en las mismas unidades. */
export function Meter({
  value,
  max,
  color = "#E8793A",
  className,
  label,
  "aria-label": ariaLabel,
  valueText,
}: {
  value: number;
  max: number;
  color?: string;
  className?: string;
  /** Nombre accesible (alias de `aria-label`). */
  label?: string;
  "aria-label"?: string;
  /** Texto leído por lectores de pantalla; por defecto "{value} de {max}". */
  valueText?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={ariaLabel ?? label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText ?? `${value.toLocaleString("es-CO")} de ${max.toLocaleString("es-CO")}`}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <div className="h-full rounded-full motion-safe:transition-[width]" style={{ width: `${pct}%`, backgroundColor: color }} />
    </div>
  );
}
