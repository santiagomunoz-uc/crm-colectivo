"use client";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Field, SelectField, toOptions } from "@/components/crm/field";
import { useMembers, useServiceLines } from "@/hooks/use-catalogs";
import { ACCOUNT_KIND_LABEL, CHANNEL_LABEL, LANGUAGE_LABEL, REGIONS } from "@/lib/labels";
import { numOrNull } from "@/lib/format";
import type { Account, AccountInput, AccountKind, ContactChannel } from "@/lib/types";

/** Estado de formulario: todo como texto para inputs controlados. */
export type AccountFormState = Record<
  | "name" | "kind" | "priority" | "country" | "city" | "region" | "sector" | "recent_award" | "award_month"
  | "offer" | "website" | "email" | "phone" | "channel" | "language" | "owner_id" | "service_line_id"
  | "platform" | "platform_url" | "budget_min_usd" | "budget_max_usd" | "proposals_count" | "source" | "notes"
  | "source_url" | "conflict" | "conflict_note",
  string
>;

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export function accountToForm(a?: Partial<Account>): AccountFormState {
  return {
    name: s(a?.name),
    kind: s(a?.kind ?? "empresa"),
    priority: s(a?.priority),
    country: s(a?.country),
    city: s(a?.city),
    region: s(a?.region),
    sector: s(a?.sector),
    recent_award: s(a?.recent_award),
    award_month: s(a?.award_month),
    offer: s(a?.offer),
    website: s(a?.website),
    email: s(a?.email),
    phone: s(a?.phone),
    channel: s(a?.channel),
    language: s(a?.language ?? "es"),
    owner_id: s(a?.owner_id),
    service_line_id: s(a?.service_line_id),
    platform: s(a?.platform),
    platform_url: s(a?.platform_url),
    budget_min_usd: s(a?.budget_min_usd),
    budget_max_usd: s(a?.budget_max_usd),
    proposals_count: s(a?.proposals_count),
    source: s(a?.source),
    notes: s(a?.notes),
    source_url: s(a?.source_url),
    /** "1" = con conflicto de interés */
    conflict: a?.conflict ? "1" : "",
    conflict_note: s(a?.conflict_note),
  };
}

const t = (v: string) => (v.trim() === "" ? null : v.trim());
const int = (v: string) => {
  const n = numOrNull(v);
  return n === null ? null : Math.round(n);
};

export function formToAccountInput(f: AccountFormState): AccountInput {
  return {
    name: f.name.trim(),
    kind: f.kind as AccountKind,
    priority: int(f.priority),
    country: t(f.country),
    city: t(f.city),
    region: t(f.region),
    sector: t(f.sector),
    recent_award: t(f.recent_award),
    award_month: t(f.award_month),
    offer: t(f.offer),
    website: t(f.website),
    email: t(f.email),
    phone: t(f.phone),
    channel: (t(f.channel) as ContactChannel | null) ?? null,
    language: t(f.language) ?? "es",
    owner_id: t(f.owner_id),
    service_line_id: int(f.service_line_id),
    platform: t(f.platform),
    platform_url: t(f.platform_url),
    budget_min_usd: numOrNull(f.budget_min_usd),
    budget_max_usd: numOrNull(f.budget_max_usd),
    proposals_count: int(f.proposals_count),
    source: t(f.source),
    notes: t(f.notes),
    source_url: t(f.source_url),
    conflict: f.conflict === "1",
    conflict_note: f.conflict === "1" ? t(f.conflict_note) : null,
  };
}

export function AccountFields({
  value,
  onChange,
  idPrefix = "acc",
  compact = false,
}: {
  value: AccountFormState;
  onChange: (next: AccountFormState) => void;
  idPrefix?: string;
  compact?: boolean;
}) {
  const { members } = useMembers();
  const { lines } = useServiceLines();
  const set = (k: keyof AccountFormState) => (v: string) => onChange({ ...value, [k]: v });
  const input = (k: keyof AccountFormState, props: React.ComponentProps<typeof Input> = {}) => (
    <Input id={`${idPrefix}-${k}`} value={value[k]} onChange={(e) => set(k)(e.target.value)} {...props} />
  );
  const isOpen = value.kind === "proyecto_abierto";

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label="Nombre *" htmlFor={`${idPrefix}-name`} className="sm:col-span-2">
        {input("name", { required: true })}
      </Field>
      <Field label="Tipo">
        <SelectField value={value.kind} onChange={set("kind")} options={toOptions(ACCOUNT_KIND_LABEL)} />
      </Field>
      <Field label="Prioridad (1–10)" htmlFor={`${idPrefix}-priority`}>
        {input("priority", { type: "number", min: 1, max: 10, inputMode: "numeric" })}
      </Field>
      <Field label="Responsable">
        <SelectField
          value={value.owner_id}
          onChange={set("owner_id")}
          placeholder="Sin asignar"
          options={members.map((m) => ({ value: m.id, label: `${m.code} · ${m.full_name}` }))}
        />
      </Field>
      <Field label="Línea de servicio">
        <SelectField
          value={value.service_line_id}
          onChange={set("service_line_id")}
          placeholder="—"
          options={lines.map((l) => ({ value: String(l.id), label: l.name }))}
        />
      </Field>
      <Field label="Sector (a qué se dedica)" htmlFor={`${idPrefix}-sector`} className="sm:col-span-2">
        {input("sector")}
      </Field>
      <Field label="País" htmlFor={`${idPrefix}-country`}>{input("country")}</Field>
      <Field label="Ciudad" htmlFor={`${idPrefix}-city`}>{input("city")}</Field>
      <Field label="Región">
        <SelectField value={value.region} onChange={set("region")} placeholder="—" options={REGIONS.map((r) => ({ value: r, label: r }))} />
      </Field>
      <Field label="Idioma">
        <SelectField value={value.language} onChange={set("language")} options={toOptions(LANGUAGE_LABEL)} />
      </Field>
      <Field label="Acaba de ganar (contrato)" htmlFor={`${idPrefix}-recent_award`} className="sm:col-span-2">
        {input("recent_award")}
      </Field>
      {!compact && (
        <Field label="Mes del contrato" htmlFor={`${idPrefix}-award_month`}>
          {input("award_month", { placeholder: "sep / oct / nov / dic" })}
        </Field>
      )}
      <Field label="Fuente" htmlFor={`${idPrefix}-source`}>
        {input("source", { placeholder: "SECOP II, TED, Workana…" })}
      </Field>
      <Field label="Enlace de origen" htmlFor={`${idPrefix}-source_url`} hint="Contrato en SECOP/TED, ficha del directorio…">
        {input("source_url", { type: "text", inputMode: "url" })}
      </Field>
      <Field label="Qué ofrecerle" htmlFor={`${idPrefix}-offer`} className="sm:col-span-2">
        <Textarea id={`${idPrefix}-offer`} rows={2} value={value.offer} onChange={(e) => set("offer")(e.target.value)} />
      </Field>
      <Field label="Cómo empezar (canal)">
        <SelectField value={value.channel} onChange={set("channel")} placeholder="—" options={toOptions(CHANNEL_LABEL)} />
      </Field>
      <Field label="Sitio web" htmlFor={`${idPrefix}-website`}>{input("website", { type: "text", inputMode: "url" })}</Field>
      <Field label="Correo" htmlFor={`${idPrefix}-email`}>{input("email", { type: "email" })}</Field>
      <Field label="Teléfono" htmlFor={`${idPrefix}-phone`}>{input("phone", { type: "tel" })}</Field>
      {isOpen && (
        <>
          <Field label="Plataforma" htmlFor={`${idPrefix}-platform`}>{input("platform", { placeholder: "Workana / Freelancer.com" })}</Field>
          <Field label="URL en la plataforma" htmlFor={`${idPrefix}-platform_url`}>{input("platform_url", { inputMode: "url" })}</Field>
          <Field label="Presupuesto mín. (USD)" htmlFor={`${idPrefix}-budget_min_usd`}>
            {input("budget_min_usd", { type: "number", min: 0, step: "any" })}
          </Field>
          <Field label="Presupuesto máx. (USD)" htmlFor={`${idPrefix}-budget_max_usd`}>
            {input("budget_max_usd", { type: "number", min: 0, step: "any" })}
          </Field>
          <Field label="Propuestas recibidas" htmlFor={`${idPrefix}-proposals_count`}>
            {input("proposals_count", { type: "number", min: 0 })}
          </Field>
        </>
      )}
      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <Label className="flex items-center gap-2 text-sm font-normal pointer-coarse:min-h-11">
          <Checkbox checked={value.conflict === "1"} onCheckedChange={(c) => set("conflict")(c === true ? "1" : "")} />
          Conflicto de interés (cliente del empleador o competidor): no se contacta
        </Label>
        {value.conflict === "1" && (
          <Field label="Motivo del conflicto" htmlFor={`${idPrefix}-conflict_note`}>
            {input("conflict_note")}
          </Field>
        )}
      </div>
      <Field label="Notas" htmlFor={`${idPrefix}-notes`} className="sm:col-span-2">
        <Textarea id={`${idPrefix}-notes`} rows={3} value={value.notes} onChange={(e) => set("notes")(e.target.value)} />
      </Field>
    </div>
  );
}
