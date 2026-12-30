"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AccountFields, accountToForm, formToAccountInput } from "@/components/crm/account-fields";
import { useCurrentMember } from "@/hooks/use-catalogs";
import { mutate } from "@/hooks/use-api";
import { api } from "@/lib/api";

export function AccountCreateDialog({ onCreated }: { onCreated?: () => void }) {
  const router = useRouter();
  const { member } = useCurrentMember();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(accountToForm());

  function openDialog() {
    setForm(accountToForm({ owner_id: member?.id ?? null }));
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setBusy(true);
    const created = await mutate(() => api.createAccount(formToAccountInput(form)), "Cuenta creada");
    setBusy(false);
    if (created) {
      setOpen(false);
      onCreated?.();
      router.push(`/prospectos/${created.id}`);
    }
  }

  return (
    <>
      <Button onClick={openDialog} className="bg-brand-strong text-white hover:bg-brand-strong-hover">
        <Plus aria-hidden /> Nueva cuenta
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <form onSubmit={submit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Nueva cuenta</DialogTitle>
              <DialogDescription>Empresa o proyecto abierto. Empieza en estado “En frío”.</DialogDescription>
            </DialogHeader>
            <AccountFields value={form} onChange={setForm} idPrefix="new-acc" compact />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy || !form.name.trim()}>
                {busy && <Loader2 className="animate-spin" aria-hidden />}
                Crear cuenta
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
