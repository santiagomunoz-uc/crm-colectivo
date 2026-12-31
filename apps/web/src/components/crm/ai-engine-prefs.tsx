"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Field, SelectField } from "@/components/crm/field";
import { ErrorState } from "@/components/crm/states";
import { mutate, useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { AI_ENGINE_CHOICES, type AiEngineChoice, type AiEnginePrefs } from "@/lib/types";
import { cn } from "@/lib/utils";

export const AI_ENGINE_CHOICE_LABEL: Record<AiEngineChoice, string> = {
  auto: "Automático (recomendado)",
  claude: "Claude Code",
  opencode: "OpenCode",
  gemini: "Gemini CLI",
  antigravity: "Antigravity",
};

export const AI_ENGINE_PREFS_HELP =
  "Se usa primero el que elijas en el PC que atienda el trabajo; si no está disponible allí, se usa el siguiente del orden automático.";
export const ANTIGRAVITY_WARNING = "Lento y no se puede limitar: puede ejecutar comandos en el PC.";

const OPTIONS = AI_ENGINE_CHOICES.map((value) => ({ value, label: AI_ENGINE_CHOICE_LABEL[value] }));
const FIELDS: { key: keyof AiEnginePrefs; label: string }[] = [
  { key: "busqueda", label: "Para buscar prospectos" },
  { key: "mensaje", label: "Para redactar mensajes" },
];

/** Tarjeta "Motor de IA" de Mi cuenta: elige el motor preferido para cada tipo de trabajo y lo guarda con PUT. */
export function AiEnginePrefsCard({ className }: { className?: string }) {
  const prefs = useApi("me:ai-engines", api.aiEnginePrefs);
  const [draft, setDraft] = useState<AiEnginePrefs | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (prefs.data) setDraft(prefs.data);
  }, [prefs.data]);

  const dirty = !!draft && !!prefs.data && (draft.busqueda !== prefs.data.busqueda || draft.mensaje !== prefs.data.mensaje);

  async function save() {
    if (!draft || !dirty) return;
    setSaving(true);
    const saved = await mutate(() => api.updateAiEnginePrefs(draft), "Preferencia guardada");
    setSaving(false);
    if (saved) prefs.setData(saved);
  }

  return (
    <Card size="sm" className={cn("max-w-2xl", className)} data-testid="ai-engine-prefs">
      <CardHeader>
        <CardTitle>Motor de IA</CardTitle>
        <CardDescription>{AI_ENGINE_PREFS_HELP}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {prefs.error && !prefs.data ? (
          <ErrorState onRetry={() => void prefs.reload()} />
        ) : !draft ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-busy="true">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {FIELDS.map(({ key, label }) => (
                <Field key={key} label={label} hint={draft[key] === "antigravity" ? ANTIGRAVITY_WARNING : undefined}>
                  <SelectField
                    value={draft[key]}
                    onChange={(v) => setDraft({ ...draft, [key]: v as AiEngineChoice })}
                    options={OPTIONS}
                    disabled={saving}
                    className="w-full"
                  />
                </Field>
              ))}
            </div>
            <Button type="submit" disabled={!dirty || saving} aria-busy={saving || undefined} className="bg-brand-strong text-white hover:bg-brand-strong-hover">
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />} Guardar
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * "Motor preferido: X · Cambiar" junto al estado del motor (búsqueda y mensajes). Solo si eligió uno distinto de Automático.
 * Si falla la lectura no muestra nada (el trabajo usa el orden automático igual).
 */
export function PreferredEngineLink({ kind, active = true, className }: { kind: keyof AiEnginePrefs; active?: boolean; className?: string }) {
  const [choice, setChoice] = useState<AiEngineChoice | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    (async () => {
      try {
        const prefs = await api.aiEnginePrefs();
        if (!cancelled) setChoice(prefs?.[kind] ?? null);
      } catch {
        /* sin preferencia visible */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, kind]);

  if (!choice || choice === "auto") return null;
  return (
    <p data-testid="preferred-engine" className={cn("text-xs text-muted-foreground", className)}>
      Motor preferido: {AI_ENGINE_CHOICE_LABEL[choice]} ·{" "}
      <Link href="/cuenta" className="font-medium text-brand-text underline underline-offset-2">
        Cambiar
      </Link>
    </p>
  );
}
