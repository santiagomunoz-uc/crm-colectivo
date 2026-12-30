"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectField, toOptions } from "@/components/crm/field";
import { LineMultiSelect } from "@/components/crm/line-chips";
import { mutate } from "@/hooks/use-api";
import { useCurrentMember, useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { numOrNull } from "@/lib/format";
import { BILLING_LABEL, MIN_HOURLY_RATE_COP, PACKAGE_LABEL, PACKAGE_LINES, PROJECT_STATUS_LABEL } from "@/lib/labels";
import { PROJECT_STATUSES, type Account, type BillingType, type PackageType, type ProjectStatus } from "@/lib/types";

export function ProjectCreateDialog() {
  const router = useRouter();
  const { members } = useMembers();
  const { member: me } = useCurrentMember();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [accountId, setAccountId] = useState("");
  const [status, setStatus] = useState<ProjectStatus>("propuesta");
  const [pkg, setPkg] = useState<PackageType>("a_medida");
  const [billing, setBilling] = useState<BillingType>("proyecto_cerrado");
  const [lines, setLines] = useState<number[]>([]);
  const [leadId, setLeadId] = useState("");
  const [soldById, setSoldById] = useState("");
  const [hours, setHours] = useState("");
  const [rate, setRate] = useState(String(MIN_HOURLY_RATE_COP));
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");

  function openDialog() {
    setName("");
    setDescription("");
    setAccountId("");
    setStatus("propuesta");
    setPkg("a_medida");
    setBilling("proyecto_cerrado");
    setLines([]);
    setLeadId(me?.id ?? "");
    setSoldById(me?.id ?? "");
    setHours("");
    setRate(String(MIN_HOURLY_RATE_COP));
    setAmount("");
    setDueDate("");
    setOpen(true);
    api
      .accounts()
      .then(setAccounts)
      .catch(() => setAccounts([]));
  }

  function changePackage(p: PackageType) {
    setPkg(p);
    if (PACKAGE_LINES[p].length) setLines([...PACKAGE_LINES[p]].sort((a, b) => a - b));
  }

  const rateN = numOrNull(rate);
  const rateInvalid = rateN !== null && rateN < MIN_HOURLY_RATE_COP;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || rateInvalid) return;
    setBusy(true);
    const project = await mutate(
      () =>
        api.createProject({
          name: name.trim(),
          description: description.trim() || null,
          account_id: accountId || null,
          status,
          package: pkg,
          billing,
          service_line_ids: lines,
          lead_id: leadId || null,
          sold_by_id: soldById || null,
          estimated_hours: numOrNull(hours),
          hourly_rate_cop: rateN ?? MIN_HOURLY_RATE_COP,
          amount_cop: numOrNull(amount),
          due_date: dueDate || null,
        }),
      "Proyecto creado",
    );
    setBusy(false);
    if (project) {
      setOpen(false);
      router.push(`/proyectos/${project.id}`);
    }
  }

  const memberOptions = members.map((m) => ({ value: m.id, label: `${m.code} · ${m.full_name}` }));

  return (
    <>
      <Button onClick={openDialog} className="bg-brand-strong text-white hover:bg-brand-strong-hover">
        <Plus aria-hidden /> Nuevo proyecto
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <form onSubmit={submit} className="flex flex-col gap-3">
            <DialogHeader>
              <DialogTitle>Nuevo proyecto</DialogTitle>
              <DialogDescription>Con o sin cuenta asociada. Para un prospecto ganado usa “Convertir en proyecto” en su ficha.</DialogDescription>
            </DialogHeader>
            <Field label="Nombre *" htmlFor="np-name">
              <Input id="np-name" required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Cuenta (opcional)">
                <SelectField
                  value={accountId}
                  onChange={setAccountId}
                  placeholder="Sin cuenta"
                  options={accounts.map((a) => ({ value: a.id, label: a.name }))}
                />
              </Field>
              <Field label="Estado inicial">
                <SelectField value={status} onChange={(v) => setStatus(v as ProjectStatus)} options={toOptions(PROJECT_STATUS_LABEL, PROJECT_STATUSES)} />
              </Field>
              <Field label="Paquete">
                <SelectField value={pkg} onChange={(v) => changePackage(v as PackageType)} options={toOptions(PACKAGE_LABEL)} />
              </Field>
              <Field label="Cobro">
                <SelectField value={billing} onChange={(v) => setBilling(v as BillingType)} options={toOptions(BILLING_LABEL)} />
              </Field>
              <Field label="Responsable">
                <SelectField value={leadId} onChange={setLeadId} placeholder="Sin asignar" options={memberOptions} />
              </Field>
              <Field label="Quién vendió (10 % comercial)">
                <SelectField value={soldById} onChange={setSoldById} placeholder="—" options={memberOptions} />
              </Field>
              <Field label="Horas estimadas" htmlFor="np-hours">
                <Input id="np-hours" type="number" min={0} step="0.5" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
              </Field>
              <Field
                label="Tarifa por hora (COP)"
                htmlFor="np-rate"
                hint={rateInvalid ? undefined : "Mínimo 42.000 COP/h"}
                error={rateInvalid ? "Mínimo 42.000 COP/h" : undefined}
              >
                <Input
                  id="np-rate"
                  type="number"
                  min={MIN_HOURLY_RATE_COP}
                  step="1000"
                  inputMode="numeric"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              </Field>
              <Field label="Monto acordado (COP)" htmlFor="np-amount">
                <Input id="np-amount" type="number" min={0} step="1000" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="Fecha de entrega" htmlFor="np-due">
                <Input id="np-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </Field>
            </div>
            <Field label="Líneas de servicio">
              <LineMultiSelect value={lines} onChange={setLines} />
            </Field>
            <Field label="Descripción" htmlFor="np-desc">
              <Textarea id="np-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy || !name.trim() || rateInvalid}>
                {busy && <Loader2 className="animate-spin" aria-hidden />}
                Crear proyecto
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
