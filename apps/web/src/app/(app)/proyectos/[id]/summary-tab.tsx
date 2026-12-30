"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectField, toOptions } from "@/components/crm/field";
import { LineMultiSelect } from "@/components/crm/line-chips";
import { mutate } from "@/hooks/use-api";
import { useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { formatCOP, formatDate, moneyInput, num, parseDecimal, parseMoney } from "@/lib/format";
import { BILLING_LABEL, MIN_HOURLY_RATE_COP, PACKAGE_LABEL, PACKAGE_LINES } from "@/lib/labels";
import type { BillingType, PackageType, ProjectDetail } from "@/lib/types";

interface Form {
  name: string;
  description: string;
  package: PackageType;
  billing: BillingType;
  lead_id: string;
  sold_by_id: string;
  service_line_ids: number[];
  estimated_hours: string;
  hourly_rate_cop: string;
  direct_costs_cop: string;
  amount_cop: string;
  platform_fee_cop: string;
  start_date: string;
  due_date: string;
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
/** "40.00" (numeric de Postgres) → "40"; "2.5" → "2,5". */
const hoursInput = (v: unknown) => {
  const n = parseDecimal(s(v));
  return n === null ? "" : String(n).replace(".", ",");
};

function toForm(p: ProjectDetail): Form {
  return {
    name: p.name,
    description: s(p.description),
    package: p.package,
    billing: p.billing,
    lead_id: s(p.lead_id),
    sold_by_id: s(p.sold_by_id),
    service_line_ids: [...(p.service_line_ids ?? [])],
    estimated_hours: hoursInput(p.estimated_hours),
    hourly_rate_cop: moneyInput(p.hourly_rate_cop),
    direct_costs_cop: moneyInput(p.direct_costs_cop),
    amount_cop: moneyInput(p.amount_cop),
    platform_fee_cop: moneyInput(p.platform_fee_cop),
    start_date: s(p.start_date),
    due_date: s(p.due_date),
  };
}

export function SummaryTab({ project, onSaved }: { project: ProjectDetail; onSaved: () => void }) {
  const { members } = useMembers();
  const [form, setForm] = useState<Form>(() => toForm(project));
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState<"advance_paid" | "final_paid" | null>(null);
  useEffect(() => setForm(toForm(project)), [project]);

  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(project));
  const rate = parseMoney(form.hourly_rate_cop);
  const rateInvalid = rate === null || rate < MIN_HOURLY_RATE_COP;
  const set = <K extends keyof Form>(k: K) => (v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const memberOptions = members.map((m) => ({ value: m.id, label: `${m.code} · ${m.full_name}` }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || rateInvalid) return;
    setBusy(true);
    const ok = await mutate(
      () =>
        api.updateProject(project.id, {
          name: form.name.trim(),
          description: form.description.trim() || null,
          package: form.package,
          billing: form.billing,
          lead_id: form.lead_id || null,
          sold_by_id: form.sold_by_id || null,
          service_line_ids: form.service_line_ids,
          estimated_hours: parseDecimal(form.estimated_hours),
          hourly_rate_cop: rate ?? MIN_HOURLY_RATE_COP,
          direct_costs_cop: parseMoney(form.direct_costs_cop) ?? 0,
          amount_cop: parseMoney(form.amount_cop),
          platform_fee_cop: parseMoney(form.platform_fee_cop) ?? 0,
          start_date: form.start_date || null,
          due_date: form.due_date || null,
        }),
      "Proyecto guardado",
    );
    setBusy(false);
    if (ok) onSaved();
  }

  async function togglePaid(field: "advance_paid" | "final_paid", value: boolean) {
    setPaying(field);
    const ok = await mutate(
      () => api.updateProject(project.id, { [field]: value }),
      field === "advance_paid" ? (value ? "Anticipo marcado como cobrado" : "Anticipo pendiente") : value ? "Pago final cobrado" : "Pago final pendiente",
    );
    setPaying(null);
    if (ok) onSaved();
  }

  const amount = num(project.amount_cop);

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <Card size="sm">
        <form onSubmit={save} className="contents">
          <CardHeader>
            <CardTitle>Datos del proyecto</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Nombre *" htmlFor="p-name" className="sm:col-span-2">
              <Input id="p-name" required value={form.name} onChange={(e) => set("name")(e.target.value)} />
            </Field>
            <Field label="Paquete">
              <SelectField
                value={form.package}
                onChange={(v) => {
                  const p = v as PackageType;
                  setForm((f) => ({ ...f, package: p, service_line_ids: PACKAGE_LINES[p].length ? [...PACKAGE_LINES[p]].sort((a, b) => a - b) : f.service_line_ids }));
                }}
                options={toOptions(PACKAGE_LABEL)}
              />
            </Field>
            <Field label="Cobro">
              <SelectField value={form.billing} onChange={(v) => set("billing")(v as BillingType)} options={toOptions(BILLING_LABEL)} />
            </Field>
            <Field label="Responsable">
              <SelectField value={form.lead_id} onChange={set("lead_id")} placeholder="Sin asignar" options={memberOptions} />
            </Field>
            <Field label="Quién vendió (10 % comercial)">
              <SelectField value={form.sold_by_id} onChange={set("sold_by_id")} placeholder="—" options={memberOptions} />
            </Field>
            <Field label="Líneas de servicio" className="sm:col-span-2">
              <LineMultiSelect value={form.service_line_ids} onChange={set("service_line_ids")} />
            </Field>
            <Field label="Horas estimadas" htmlFor="p-hours">
              <Input id="p-hours" type="text" inputMode="decimal" placeholder="40" value={form.estimated_hours} onChange={(e) => set("estimated_hours")(e.target.value)} />
            </Field>
            <Field
              label="Tarifa por hora (COP)"
              htmlFor="p-rate"
              hint={rateInvalid ? undefined : "Mínimo 42.000 COP/h"}
              error={rateInvalid ? "La tarifa mínima es 42.000 COP/h" : undefined}
            >
              <Input
                id="p-rate"
                type="text"
                inputMode="numeric"
                placeholder="42.000"
                value={form.hourly_rate_cop}
                onChange={(e) => set("hourly_rate_cop")(e.target.value)}
              />
            </Field>
            <Field label="Costos directos (COP)" htmlFor="p-costs">
              <Input id="p-costs" type="text" inputMode="numeric" placeholder="0" value={form.direct_costs_cop} onChange={(e) => set("direct_costs_cop")(e.target.value)} />
            </Field>
            <Field label="Monto acordado (COP)" htmlFor="p-amount">
              <Input id="p-amount" type="text" inputMode="numeric" placeholder="1.500.000" value={form.amount_cop} onChange={(e) => set("amount_cop")(e.target.value)} />
            </Field>
            <Field label="Comisión de plataforma (COP)" htmlFor="p-fee">
              <Input id="p-fee" type="text" inputMode="numeric" placeholder="0" value={form.platform_fee_cop} onChange={(e) => set("platform_fee_cop")(e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Inicio" htmlFor="p-start">
                <Input id="p-start" type="date" value={form.start_date} onChange={(e) => set("start_date")(e.target.value)} />
              </Field>
              <Field label="Entrega" htmlFor="p-due">
                <Input id="p-due" type="date" value={form.due_date} onChange={(e) => set("due_date")(e.target.value)} />
              </Field>
            </div>
            <Field label="Descripción" htmlFor="p-desc" className="sm:col-span-2">
              <Textarea id="p-desc" rows={3} value={form.description} onChange={(e) => set("description")(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2 sm:col-span-2">
              {dirty && (
                <Button type="button" variant="outline" size="sm" onClick={() => setForm(toForm(project))}>
                  Descartar
                </Button>
              )}
              <Button type="submit" size="sm" disabled={!dirty || busy || rateInvalid} aria-busy={busy}>
                {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Save />} Guardar
              </Button>
            </div>
          </CardContent>
        </form>
      </Card>

      <div className="space-y-3">
        <Card size="sm">
          <CardHeader>
            <CardTitle>Cobros</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Label className="flex items-start gap-2 text-sm font-normal">
              <Checkbox checked={project.advance_paid} disabled={paying !== null} onCheckedChange={(v) => togglePaid("advance_paid", v === true)} className="mt-0.5" />
              <span>
                Anticipo 50 % cobrado
                <span className="block text-xs text-muted-foreground tabular-nums">{amount ? formatCOP(amount / 2) : "Define el monto"}</span>
              </span>
            </Label>
            <Label className="flex items-start gap-2 text-sm font-normal">
              <Checkbox checked={project.final_paid} disabled={paying !== null} onCheckedChange={(v) => togglePaid("final_paid", v === true)} className="mt-0.5" />
              <span>
                Pago final cobrado
                <span className="block text-xs text-muted-foreground tabular-nums">{amount ? formatCOP(amount / 2) : "—"}</span>
              </span>
            </Label>
            <p className="text-xs text-muted-foreground">Regla: 50 % de anticipo antes de empezar.</p>
          </CardContent>
        </Card>
        <Card size="sm">
          <CardContent className="space-y-1.5 text-xs">
            <Row label="Cuenta">
              {project.account ? (
                <Link href={`/prospectos/${project.account.id}`} className="font-medium text-navy hover:text-brand-text">
                  {project.account.name}
                </Link>
              ) : (
                "Sin cuenta"
              )}
            </Row>
            <Row label="Monto">{formatCOP(project.amount_cop)}</Row>
            <Row label="Entregado">{formatDate(project.delivered_at)}</Row>
            <Row label="Creado">{formatDate(project.created_at)}</Row>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right tabular-nums">{children}</span>
    </div>
  );
}
