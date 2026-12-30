"use client";

import { useState } from "react";
import { Loader2, Mail, Pencil, Phone, Plus, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field } from "@/components/crm/field";
import { ConfirmDialog } from "@/components/crm/confirm-button";
import { EmptyState } from "@/components/crm/states";
import { mutate } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { ensureUrl } from "@/lib/format";
import type { Contact } from "@/lib/types";

type Form = { full_name: string; position: string; email: string; phone: string; linkedin: string; is_decision_maker: boolean };
const empty: Form = { full_name: "", position: "", email: "", phone: "", linkedin: "", is_decision_maker: false };
const n = (v: string) => (v.trim() ? v.trim() : null);

export function ContactsCard({ accountId, contacts, onChange }: { accountId: string; contacts: Contact[]; onChange: () => void }) {
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const [form, setForm] = useState<Form>(empty);
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<Contact | null>(null);

  function open(c: Contact | "new") {
    setEditing(c);
    setForm(
      c === "new"
        ? empty
        : {
            full_name: c.full_name,
            position: c.position ?? "",
            email: c.email ?? "",
            phone: c.phone ?? "",
            linkedin: c.linkedin ?? "",
            is_decision_maker: c.is_decision_maker,
          },
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.full_name.trim()) return;
    const body = {
      full_name: form.full_name.trim(),
      position: n(form.position),
      email: n(form.email),
      phone: n(form.phone),
      linkedin: n(form.linkedin),
      is_decision_maker: form.is_decision_maker,
    };
    setBusy(true);
    const ok = await mutate(
      () => (editing === "new" ? api.createContact(accountId, body) : api.updateContact((editing as Contact).id, body)),
      editing === "new" ? "Contacto agregado" : "Contacto actualizado",
    );
    setBusy(false);
    if (ok) {
      setEditing(null);
      onChange();
    }
  }

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Contactos</CardTitle>
        <CardAction>
          <Button size="xs" variant="outline" onClick={() => open("new")}>
            <Plus /> Agregar
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {contacts.length === 0 ? (
          <EmptyState icon={UserRound} title="Sin contactos" description="Agrega a la persona que decide o a quien escribirle." />
        ) : (
          <ul className="divide-y">
            {contacts.map((c) => (
              <li key={c.id} className="flex items-start gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {c.full_name}
                    {c.is_decision_maker && (
                      <span className="ml-1.5 rounded bg-brand/10 px-1 text-xs font-semibold text-brand-text">decide</span>
                    )}
                  </p>
                  {c.position && <p className="text-xs text-muted-foreground">{c.position}</p>}
                  <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                    {c.email && (
                      <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 text-navy hover:text-brand-text">
                        <Mail className="size-3" /> {c.email}
                      </a>
                    )}
                    {c.phone && (
                      <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 text-navy hover:text-brand-text">
                        <Phone className="size-3" /> {c.phone}
                      </a>
                    )}
                    {c.linkedin && (
                      <a href={ensureUrl(c.linkedin) ?? "#"} target="_blank" rel="noreferrer" className="text-navy hover:text-brand-text">
                        LinkedIn
                      </a>
                    )}
                  </div>
                </div>
                <Button size="icon-xs" variant="ghost" onClick={() => open(c)} aria-label={`Editar contacto ${c.full_name}`}>
                  <Pencil />
                </Button>
                <Button size="icon-xs" variant="ghost" onClick={() => setToDelete(c)} aria-label={`Eliminar contacto ${c.full_name}`}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={save} className="flex flex-col gap-3">
            <DialogHeader>
              <DialogTitle>{editing === "new" ? "Nuevo contacto" : "Editar contacto"}</DialogTitle>
            </DialogHeader>
            <Field label="Nombre completo *" htmlFor="c-name">
              <Input id="c-name" required value={form.full_name} onChange={set("full_name")} />
            </Field>
            <Field label="Cargo" htmlFor="c-pos">
              <Input id="c-pos" value={form.position} onChange={set("position")} />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Correo" htmlFor="c-email">
                <Input id="c-email" type="email" value={form.email} onChange={set("email")} />
              </Field>
              <Field label="Teléfono" htmlFor="c-phone">
                <Input id="c-phone" type="tel" value={form.phone} onChange={set("phone")} />
              </Field>
            </div>
            <Field label="LinkedIn" htmlFor="c-li">
              <Input id="c-li" value={form.linkedin} onChange={set("linkedin")} />
            </Field>
            <Label className="flex items-center gap-2 text-sm font-normal">
              <Checkbox
                checked={form.is_decision_maker}
                onCheckedChange={(v) => setForm((f) => ({ ...f, is_decision_maker: v === true }))}
              />
              Toma la decisión
            </Label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={busy || !form.full_name.trim()} aria-busy={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden />} Guardar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="¿Eliminar contacto?"
        description={toDelete ? `Se eliminará a ${toDelete.full_name}. No se puede deshacer.` : undefined}
        onConfirm={async () => {
          if (!toDelete) return;
          const ok = await mutate(() => api.deleteContact(toDelete.id), "Contacto eliminado");
          if (ok) onChange();
        }}
      />
    </Card>
  );
}
