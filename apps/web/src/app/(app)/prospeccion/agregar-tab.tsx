"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CircleCheck, Loader2, Plus, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectField, toOptions } from "@/components/crm/field";
import { DuplicateItem, OutreachRuleNote } from "@/components/crm/qualification";
import { MUTATION_ERROR_DURATION_MS } from "@/hooks/use-api";
import { useCurrentMember, useMembers, useServiceLines } from "@/hooks/use-catalogs";
import { api, describeError } from "@/lib/api";
import { ACCOUNT_KIND_LABEL, CHANNEL_LABEL } from "@/lib/labels";
import { OPEN_PROJECT_SOURCES, PROSPECT_SOURCES } from "@/lib/prospecting";
import type { AccountInput, AccountKind, ContactChannel, Duplicate, DuplicateCheckInput } from "@/lib/types";

export const DUPLICATE_DEBOUNCE_MS = 400;

interface QuickForm {
  name: string;
  kind: AccountKind;
  source: string;
  source_url: string;
  platform_url: string;
  country: string;
  city: string;
  sector: string;
  website: string;
  email: string;
  phone: string;
  channel: string;
  offer: string;
  owner_id: string;
  service_line_id: string;
  recent_award: string;
  conflict: boolean;
  conflict_note: string;
}

function emptyForm(keep: Partial<QuickForm> = {}): QuickForm {
  return {
    name: "",
    kind: "empresa",
    source: "",
    source_url: "",
    platform_url: "",
    country: "",
    city: "",
    sector: "",
    website: "",
    email: "",
    phone: "",
    channel: "",
    offer: "",
    owner_id: "",
    service_line_id: "",
    recent_award: "",
    conflict: false,
    conflict_note: "",
    ...keep,
  };
}

const t = (v: string) => (v.trim() === "" ? null : v.trim());

function toInput(f: QuickForm): AccountInput {
  const isOpen = f.kind === "proyecto_abierto";
  return {
    name: f.name.trim(),
    kind: f.kind,
    source: t(f.source),
    source_url: t(f.source_url),
    platform: isOpen && OPEN_PROJECT_SOURCES.includes(f.source) ? f.source : null,
    platform_url: isOpen ? t(f.platform_url) : null,
    country: t(f.country),
    city: t(f.city),
    sector: t(f.sector),
    website: t(f.website),
    email: t(f.email),
    phone: t(f.phone),
    channel: (t(f.channel) as ContactChannel | null) ?? null,
    offer: t(f.offer),
    owner_id: t(f.owner_id),
    service_line_id: f.service_line_id ? Number(f.service_line_id) : null,
    recent_award: t(f.recent_award),
    conflict: f.conflict,
    conflict_note: f.conflict ? t(f.conflict_note) : null,
  };
}

function checkBody(f: QuickForm): DuplicateCheckInput | null {
  const name = f.name.trim();
  if (name.length < 2) return null;
  const body: DuplicateCheckInput = { name };
  if (f.website.trim()) body.website = f.website.trim();
  if (f.email.trim()) body.email = f.email.trim();
  if (f.kind === "proyecto_abierto" && f.platform_url.trim()) body.platform_url = f.platform_url.trim();
  return body;
}

export function AgregarTab() {
  const { members } = useMembers();
  const { lines } = useServiceLines();
  const { member: me } = useCurrentMember();
  const [form, setForm] = useState<QuickForm>(() => emptyForm());
  const [nameError, setNameError] = useState<string | null>(null);
  const [dups, setDups] = useState<{ key: string; list: Duplicate[] } | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; name: string } | null>(null);
  const ownerTouched = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  // Responsable por defecto = integrante actual (si se conoce y no se ha tocado el campo)
  useEffect(() => {
    if (me && !ownerTouched.current) setForm((f) => (f.owner_id ? f : { ...f, owner_id: me.id }));
  }, [me]);

  const body = checkBody(form);
  const key = body ? JSON.stringify(body) : "";

  async function runCheck(b: DuplicateCheckInput, k: string): Promise<Duplicate[]> {
    const id = ++seq.current;
    setChecking(true);
    try {
      const res = await api.checkDuplicates(b);
      const list = res?.duplicates ?? [];
      if (id === seq.current) setDups({ key: k, list });
      return list;
    } catch {
      // Sin verificación de duplicados no se bloquea el registro.
      if (id === seq.current) setDups({ key: k, list: [] });
      return [];
    } finally {
      if (id === seq.current) setChecking(false);
    }
  }

  // Verificación en vivo, 400 ms después de dejar de escribir
  useEffect(() => {
    setConfirming(false);
    if (!body) {
      seq.current++;
      setDups(null);
      setChecking(false);
      return;
    }
    const timer = setTimeout(() => void runCheck(body, key), DUPLICATE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const set = <K extends keyof QuickForm>(k: K) => (v: QuickForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const input = (k: "name" | "source_url" | "platform_url" | "country" | "city" | "sector" | "website" | "email" | "phone" | "recent_award" | "conflict_note", props: React.ComponentProps<typeof Input> = {}) => (
    <Input id={`quick-${k}`} value={form[k]} onChange={(e) => set(k)(e.target.value)} {...props} />
  );

  const current = dups && dups.key === key ? dups.list : [];

  async function save(force: boolean) {
    if (!form.name.trim()) {
      setNameError("Escribe el nombre de la empresa o del proyecto.");
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    let list = current;
    if (!force && body && (!dups || dups.key !== key)) list = await runCheck(body, key); // la verificación en vivo no alcanzó
    if (!force && list.length > 0) {
      setBusy(false);
      setConfirming(true);
      return;
    }
    try {
      const acc = await api.createAccount(toInput(form));
      toast.success(`${acc.name} agregado a prospectos`);
      setCreated({ id: acc.id, name: acc.name });
      setForm(emptyForm({ source: form.source, owner_id: form.owner_id, kind: form.kind }));
      setDups(null);
      setConfirming(false);
      nameRef.current?.focus();
    } catch (e) {
      toast.error(describeError(e), { duration: MUTATION_ERROR_DURATION_MS });
    } finally {
      setBusy(false);
    }
  }

  const isOpen = form.kind === "proyecto_abierto";

  return (
    <Card size="sm" className="max-w-4xl">
      <CardHeader>
        <CardTitle>Agregar prospecto</CardTitle>
        <CardDescription>Captura rápida. Revisamos duplicados mientras escribes; el responsable y la fuente se conservan para el siguiente.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save(false);
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <Field label="Nombre *" htmlFor="quick-name" className="sm:col-span-2" error={nameError}>
            <Input
              id="quick-name"
              ref={nameRef}
              value={form.name}
              required
              aria-required
              onChange={(e) => {
                set("name")(e.target.value);
                if (e.target.value.trim()) setNameError(null);
              }}
            />
          </Field>

          {/* Duplicados en vivo */}
          <div className="sm:col-span-2" aria-live="polite">
            {checking && <p className="text-xs text-muted-foreground">Buscando duplicados…</p>}
            {!checking && current.length > 0 && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-950" data-testid="duplicates">
                <p className="flex items-center gap-1.5 font-medium">
                  <TriangleAlert className="size-4 shrink-0" aria-hidden />
                  {current.length === 1 ? "Posible duplicado" : `${current.length} posibles duplicados`}
                </p>
                <ul className="mt-1 space-y-0.5 pl-5 text-xs">
                  {current.map((d) => (
                    <li key={d.id} className="list-disc">
                      <DuplicateItem dup={d} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <Field label="Tipo">
            <SelectField value={form.kind} onChange={(v) => set("kind")(v as AccountKind)} options={toOptions(ACCOUNT_KIND_LABEL)} />
          </Field>
          <Field label="Fuente">
            <SelectField
              value={form.source}
              onChange={(v) => {
                setForm((f) => ({ ...f, source: v, kind: OPEN_PROJECT_SOURCES.includes(v) ? "proyecto_abierto" : f.kind }));
              }}
              placeholder="—"
              options={PROSPECT_SOURCES}
            />
          </Field>
          <Field label="Enlace de origen" htmlFor="quick-source_url" hint="Contrato en SECOP/TED, ficha del directorio…">
            {input("source_url", { inputMode: "url" })}
          </Field>
          {isOpen ? (
            <Field label="URL en la plataforma" htmlFor="quick-platform_url">
              {input("platform_url", { inputMode: "url" })}
            </Field>
          ) : (
            <Field label="Acaba de ganar (contrato)" htmlFor="quick-recent_award">
              {input("recent_award")}
            </Field>
          )}
          <Field label="País" htmlFor="quick-country">{input("country", { autoComplete: "country-name" })}</Field>
          <Field label="Ciudad" htmlFor="quick-city">{input("city")}</Field>
          {form.country.trim() && <OutreachRuleNote country={form.country} className="sm:col-span-2" />}
          <Field label="Sector (a qué se dedica)" htmlFor="quick-sector" className="sm:col-span-2">
            {input("sector")}
          </Field>
          <Field label="Sitio web" htmlFor="quick-website">{input("website", { inputMode: "url" })}</Field>
          <Field label="Correo" htmlFor="quick-email">{input("email", { type: "email" })}</Field>
          <Field label="Teléfono" htmlFor="quick-phone">{input("phone", { type: "tel" })}</Field>
          <Field label="Cómo empezar (canal)">
            <SelectField value={form.channel} onChange={set("channel")} placeholder="—" options={toOptions(CHANNEL_LABEL)} />
          </Field>
          <Field label="Qué ofrecerle" htmlFor="quick-offer" className="sm:col-span-2">
            <Textarea id="quick-offer" rows={2} value={form.offer} onChange={(e) => set("offer")(e.target.value)} />
          </Field>
          <Field label="Responsable">
            <SelectField
              value={form.owner_id}
              onChange={(v) => {
                ownerTouched.current = true;
                set("owner_id")(v);
              }}
              placeholder="Sin asignar"
              options={members.map((m) => ({ value: m.id, label: `${m.code} · ${m.full_name}` }))}
            />
          </Field>
          <Field label="Línea de servicio">
            <SelectField
              value={form.service_line_id}
              onChange={set("service_line_id")}
              placeholder="—"
              options={lines.map((l) => ({ value: String(l.id), label: l.name }))}
            />
          </Field>
          {isOpen && (
            <Field label="Acaba de ganar (contrato)" htmlFor="quick-recent_award" className="sm:col-span-2">
              {input("recent_award")}
            </Field>
          )}
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label className="flex items-center gap-2 text-sm font-normal pointer-coarse:min-h-11">
              <Checkbox checked={form.conflict} onCheckedChange={(c) => set("conflict")(c === true)} />
              Conflicto de interés (cliente del empleador o competidor): no se contacta
            </Label>
            {form.conflict && (
              <Field label="Motivo del conflicto" htmlFor="quick-conflict_note">
                {input("conflict_note")}
              </Field>
            )}
          </div>

          {confirming && current.length > 0 && (
            <div role="alert" className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-950 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
              <p>
                {current.length === 1 ? "Ya hay una cuenta parecida." : `Ya hay ${current.length} cuentas parecidas.`} Revisa el enlace antes de
                guardar otra.
              </p>
              <div className="flex shrink-0 gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(false)}>
                  Cancelar
                </Button>
                <Button type="button" size="sm" className="bg-brand-strong text-white hover:bg-brand-strong-hover" onClick={() => void save(true)} disabled={busy}>
                  {busy && <Loader2 className="animate-spin" aria-hidden />} Guardar de todos modos
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={busy} aria-busy={busy || undefined} className="bg-brand-strong text-white hover:bg-brand-strong-hover">
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />} Guardar prospecto
            </Button>
            <p role="status" className="text-xs">
              {created && (
                <span className="inline-flex items-center gap-1">
                  <CircleCheck className="size-3.5 text-green-700" aria-hidden /> Agregado:{" "}
                  <Link href={`/prospectos/${created.id}`} className="font-medium text-brand-text underline underline-offset-2">
                    {created.name}
                  </Link>
                </span>
              )}
            </p>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
