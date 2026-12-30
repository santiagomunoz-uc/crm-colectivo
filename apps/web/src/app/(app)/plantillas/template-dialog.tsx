"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, SelectField } from "@/components/crm/field";
import { PlaceholderText } from "@/components/crm/placeholder-text";
import { mutate } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { AUDIENCE_LABEL, LANGUAGE_LABEL } from "@/lib/labels";
import { findPlaceholders } from "@/lib/message";
import {
  TEMPLATE_AUDIENCES,
  TEMPLATE_LANGUAGES,
  type MessageTemplate,
  type TemplateAudience,
  type TemplateLanguage,
} from "@/lib/types";

export const NAME_MAX = 120;
export const BODY_MAX = 4000;

type Form = { name: string; language: TemplateLanguage; audience: TemplateAudience; body: string };
type Errors = Partial<Record<"name" | "body", string>>;

const EMPTY: Form = { name: "", language: "es", audience: "general", body: "" };

function toForm(t: MessageTemplate | null): Form {
  if (!t) return EMPTY;
  return {
    name: t.name,
    language: (TEMPLATE_LANGUAGES as readonly string[]).includes(t.language) ? (t.language as TemplateLanguage) : "es",
    audience: (TEMPLATE_AUDIENCES as readonly string[]).includes(t.audience) ? (t.audience as TemplateAudience) : "general",
    body: t.body,
  };
}

export function validateTemplate(f: Form): Errors {
  const e: Errors = {};
  const name = f.name.trim();
  if (!name) e.name = "Ponle un nombre a la plantilla.";
  else if (name.length > NAME_MAX) e.name = `Máximo ${NAME_MAX} caracteres.`;
  const body = f.body.trim();
  if (!body) e.body = "Escribe el mensaje base.";
  else if (body.length > BODY_MAX) e.body = `Máximo ${BODY_MAX} caracteres.`;
  return e;
}

/** Crear (`template = "new"`) o editar una plantilla. `onSaved` refresca la lista. */
export function TemplateDialog({
  template,
  onClose,
  onSaved,
}: {
  template: MessageTemplate | "new" | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = template && template !== "new" ? template : null;
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (template !== null) {
      setForm(toForm(editing));
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const errs = validateTemplate(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body = { name: form.name.trim(), language: form.language, audience: form.audience, body: form.body.trim() };
    setBusy(true);
    const ok = await mutate(
      () => (editing ? api.updateTemplate(editing.id, body) : api.createTemplate(body)),
      editing ? "Plantilla actualizada" : "Plantilla creada",
    );
    setBusy(false);
    if (ok) {
      onClose();
      onSaved();
    }
  }

  const placeholders = findPlaceholders(form.body);

  return (
    <Dialog open={template !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar plantilla" : "Nueva plantilla"}</DialogTitle>
            <DialogDescription>
              Es la base: el generador con IA de cada prospecto la usa como guía de estilo y la personaliza.
            </DialogDescription>
          </DialogHeader>
          <Field label="Nombre *" error={errors.name}>
            <Input
              value={form.name}
              maxLength={NAME_MAX}
              placeholder="Ej.: Flotas · primer contacto"
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Idioma">
              <SelectField
                value={form.language}
                onChange={(v) => setForm((f) => ({ ...f, language: v as TemplateLanguage }))}
                options={TEMPLATE_LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABEL[l] }))}
              />
            </Field>
            <Field label="Público">
              <SelectField
                value={form.audience}
                onChange={(v) => setForm((f) => ({ ...f, audience: v as TemplateAudience }))}
                options={TEMPLATE_AUDIENCES.map((a) => ({ value: a, label: AUDIENCE_LABEL[a] }))}
              />
            </Field>
          </div>
          <Field
            label="Cuerpo *"
            error={errors.body}
            hint={
              <>
                Usa [corchetes] para lo que se personaliza: [nombre], [empresa], [proyecto]… ·{" "}
                <span className="tabular-nums">
                  {form.body.length}/{BODY_MAX}
                </span>
              </>
            }
          >
            <Textarea
              rows={8}
              value={form.body}
              maxLength={BODY_MAX}
              className="max-h-72 text-sm"
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
            />
          </Field>
          <section aria-label="Vista previa" className="rounded-lg border bg-muted/40 p-3">
            <p className="mb-1 text-xs font-medium text-muted-foreground">
              Vista previa
              {placeholders.length > 0 && ` · ${placeholders.length} ${placeholders.length === 1 ? "marcador" : "marcadores"}`}
            </p>
            {form.body.trim() ? (
              <p className="text-sm leading-relaxed">
                <PlaceholderText text={form.body} />
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">Escribe el cuerpo para verlo aquí con los marcadores resaltados.</p>
            )}
          </section>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy} aria-busy={busy || undefined} className="bg-brand-strong text-white hover:bg-brand-strong-hover">
              {busy && <Loader2 className="animate-spin" aria-hidden />} Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
