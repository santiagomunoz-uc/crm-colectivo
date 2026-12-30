import { cn } from "@/lib/utils";
import {
  LEAD_STATUS_COLOR,
  LEAD_STATUS_LABEL,
  PROJECT_STATUS_COLOR,
  PROJECT_STATUS_LABEL,
  textColorFor,
} from "@/lib/labels";
import type { LeadStatus, ProjectStatus } from "@/lib/types";

/** Badge tintado: punto y fondo con el color base; texto oscurecido para ≥ 4.5:1. */
export function ColorBadge({ color, children, className }: { color: string; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-xs font-medium leading-4 whitespace-nowrap",
        className,
      )}
      style={{ backgroundColor: `${color}1F`, color: textColorFor(color) }}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
      {children}
    </span>
  );
}

export function LeadStatusBadge({ status, className }: { status: LeadStatus; className?: string }) {
  return (
    <ColorBadge color={LEAD_STATUS_COLOR[status]} className={className}>
      {LEAD_STATUS_LABEL[status]}
    </ColorBadge>
  );
}

export function ProjectStatusBadge({ status, className }: { status: ProjectStatus; className?: string }) {
  return (
    <ColorBadge color={PROJECT_STATUS_COLOR[status]} className={className}>
      {PROJECT_STATUS_LABEL[status]}
    </ColorBadge>
  );
}

export function FollowupBadge({ state }: { state: "vencido" | "hoy" | "futuro" | null }) {
  if (state === "vencido")
    return (
      <span className="inline-flex items-center rounded-md bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-700">
        vencido
      </span>
    );
  if (state === "hoy")
    return (
      <span className="inline-flex items-center rounded-md bg-orange-100 px-1.5 py-0.5 text-xs font-semibold text-orange-700">
        hoy
      </span>
    );
  return null;
}
