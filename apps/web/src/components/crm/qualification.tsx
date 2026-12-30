import Link from "next/link";
import { Ban, Check, CircleCheck, Info, X } from "lucide-react";
import { ColorBadge } from "@/components/crm/status-badge";
import { LEAD_STATUS_LABEL } from "@/lib/labels";
import { OUTREACH_DISCLAIMER, ruleForCountry } from "@/lib/outreach-rules";
import { DUPLICATE_REASON_LABEL } from "@/lib/prospecting";
import type { Duplicate, Qualification } from "@/lib/types";
import { cn } from "@/lib/utils";

const READY_COLOR = "#4E8A3A";

/** "Listo para contactar" o "Falta: …" (texto, no solo color). `compact` → "Listo" / "3/6" para tablas. */
export function ReadyBadge({ qualification, compact = false, className }: { qualification: Qualification; compact?: boolean; className?: string }) {
  const missing = qualification.checks.filter((c) => !c.ok && ["canal", "responsable", "oferta"].includes(c.key));
  if (compact) {
    return qualification.ready ? (
      <ColorBadge color={READY_COLOR} className={className}>
        Listo
      </ColorBadge>
    ) : (
      <span className={cn("text-xs text-muted-foreground tabular-nums", className)}>
        <span className="sr-only">No listo, calificación </span>
        {qualification.score}/6
      </span>
    );
  }
  if (qualification.ready) {
    return (
      <span className={cn("inline-flex items-center gap-1 rounded-md bg-green-100 px-1.5 py-0.5 text-xs font-semibold text-green-800", className)}>
        <CircleCheck className="size-3.5" aria-hidden /> Listo para contactar
      </span>
    );
  }
  const reasons = missing.map((c) => c.label.toLowerCase());
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground", className)}>
      {reasons.length > 0 ? `Falta: ${reasons.join(", ")}` : "No se contacta: conflicto de interés"}
    </span>
  );
}

/** Los seis chequeos con ícono + texto ("Sí"/"No" para lectores de pantalla). */
export function QualificationChecks({ qualification }: { qualification: Qualification }) {
  return (
    <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2" aria-label="Chequeos de calificación">
      {qualification.checks.map((c) => (
        <li key={c.key} className={cn("flex items-center gap-1.5 text-sm", !c.ok && "text-muted-foreground")}>
          {c.ok ? (
            <Check className="size-4 shrink-0 text-green-700" aria-hidden />
          ) : (
            <X className="size-4 shrink-0 text-red-700" aria-hidden />
          )}
          <span className="sr-only">{c.ok ? "Cumple:" : "No cumple:"}</span>
          {c.label}
        </li>
      ))}
    </ul>
  );
}

/** Regla del país para escribir en frío (si se conoce el país). */
export function OutreachRuleNote({ country, className }: { country: string | null | undefined; className?: string }) {
  const rule = ruleForCountry(country);
  if (!rule) return null;
  return (
    <div className={cn("flex gap-2 rounded-md border border-navy/15 bg-navy/5 p-2 text-xs", className)} data-testid="outreach-rule">
      <Info className="mt-0.5 size-3.5 shrink-0 text-navy" aria-hidden />
      <p>
        <span className="font-semibold text-navy">Antes de escribir ({rule.countries}):</span> {rule.how}
        {rule.care ? `. ${rule.care}.` : "."} <span className="text-muted-foreground">{OUTREACH_DISCLAIMER}.</span>
      </p>
    </div>
  );
}

/** Aviso de conflicto de interés (no se contacta). */
export function ConflictBanner({ note, className }: { note?: string | null; className?: string }) {
  return (
    <div className={cn("flex gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-sm text-destructive", className)}>
      <Ban className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p className="font-semibold">Conflicto de interés: no se contacta</p>
        {note && <p className="text-xs text-foreground">{note}</p>}
      </div>
    </div>
  );
}

/** "Ya existe: X · responsable SM · por nombre" con enlace a la ficha. */
export function DuplicateItem({ dup }: { dup: Pick<Duplicate, "id" | "name" | "reason"> & Partial<Pick<Duplicate, "owner_code" | "status">> }) {
  return (
    <span>
      Ya existe:{" "}
      <Link href={`/prospectos/${dup.id}`} className="font-medium text-brand-text underline underline-offset-2">
        {dup.name}
      </Link>
      {dup.status && <> · {LEAD_STATUS_LABEL[dup.status]}</>}
      {dup.owner_code !== undefined && <> · {dup.owner_code ? `responsable ${dup.owner_code}` : "sin responsable"}</>} ·{" "}
      {DUPLICATE_REASON_LABEL[dup.reason]}
    </span>
  );
}
