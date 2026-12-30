"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, SelectField, toOptions } from "@/components/crm/field";
import { LineMultiSelect } from "@/components/crm/line-chips";
import { mutate } from "@/hooks/use-api";
import { useCurrentMember, useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { parseDecimal, parseMoney } from "@/lib/format";
import { BILLING_LABEL, PACKAGE_LABEL, PACKAGE_LINES } from "@/lib/labels";
import type { AccountDetail, BillingType, PackageType } from "@/lib/types";

export function ConvertDialog({ account }: { account: AccountDetail }) {
  const router = useRouter();
  const { members } = useMembers();
  const { member: me } = useCurrentMember();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [pkg, setPkg] = useState<PackageType>("a_medida");
  const [billing, setBilling] = useState<BillingType>("proyecto_cerrado");
  const [leadId, setLeadId] = useState("");
  const [soldById, setSoldById] = useState("");
  const [amount, setAmount] = useState("");
  const [hours, setHours] = useState("");
  const [lines, setLines] = useState<number[]>([]);

  function openDialog() {
    setName(account.recent_award ? `${account.name} · ${account.recent_award}` : account.name);
    setPkg("a_medida");
    setBilling("proyecto_cerrado");
    setLeadId(account.owner_id ?? me?.id ?? "");
    setSoldById(account.owner_id ?? "");
    setAmount("");
    setHours("");
    setLines(account.service_line_id ? [account.service_line_id] : []);
    setOpen(true);
  }

  function changePackage(p: PackageType) {
    setPkg(p);
    if (PACKAGE_LINES[p].length) setLines([...PACKAGE_LINES[p]].sort((a, b) => a - b));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const amountN = parseMoney(amount);
    const hoursN = parseDecimal(hours);
    const project = await mutate(
      () =>
        api.convertAccount(account.id, {
          name: name.trim(),
          package: pkg,
          billing,
          lead_id: leadId || undefined,
          sold_by_id: soldById || undefined, // la API usa el responsable de la cuenta si se omite
          amount_cop: amountN ?? undefined,
          estimated_hours: hoursN ?? undefined,
          service_line_ids: lines.length ? lines : undefined, // la API usa la línea de la cuenta si se omite
        }),
      "Proyecto creado · cuenta marcada como Ganado",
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
        <Rocket /> Convertir en proyecto
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <form onSubmit={submit} className="flex flex-col gap-3">
            <DialogHeader>
              <DialogTitle>Convertir en proyecto</DialogTitle>
              <DialogDescription>
                Crea el proyecto en “Anticipo pendiente” y pasa la cuenta a “Ganado”.
              </DialogDescription>
            </DialogHeader>
            <Field label="Nombre del proyecto *" htmlFor="cv-name">
              <Input id="cv-name" required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                <SelectField value={soldById} onChange={setSoldById} placeholder="Responsable de la cuenta" options={memberOptions} />
              </Field>
              <Field label="Monto acordado (COP)" htmlFor="cv-amount">
                <Input id="cv-amount" type="text" inputMode="numeric" placeholder="1.500.000" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="Horas estimadas" htmlFor="cv-hours">
                <Input id="cv-hours" type="text" inputMode="decimal" placeholder="40" value={hours} onChange={(e) => setHours(e.target.value)} />
              </Field>
            </div>
            <Field label="Líneas de servicio">
              <LineMultiSelect value={lines} onChange={setLines} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy || !name.trim()} aria-busy={busy} className="bg-brand-strong text-white hover:bg-brand-strong-hover">
                {busy && <Loader2 className="animate-spin" aria-hidden />} Crear proyecto
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
