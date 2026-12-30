"use client";

import { useState } from "react";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/crm/confirm-button";
import { SelectField } from "@/components/crm/field";
import { PlaceholderText } from "@/components/crm/placeholder-text";
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from "@/components/crm/states";
import { mutate, useApi } from "@/hooks/use-api";
import { invalidateCatalog } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { AUDIENCE_LABEL, LANGUAGE_LABEL } from "@/lib/labels";
import type { MessageTemplate } from "@/lib/types";
import { TemplateDialog } from "./template-dialog";

export default function PlantillasPage() {
  const { data, loading, error, reload } = useApi("templates", api.templates);
  const [audience, setAudience] = useState("");
  const [language, setLanguage] = useState("");
  const [editing, setEditing] = useState<MessageTemplate | "new" | null>(null);
  const [toDelete, setToDelete] = useState<MessageTemplate | null>(null);
  const templates = (data ?? []).filter((t) => (!audience || t.audience === audience) && (!language || t.language === language));
  const audiences = Array.from(new Set((data ?? []).map((t) => t.audience)));
  const languages = Array.from(new Set((data ?? []).map((t) => t.language)));
  const filtered = Boolean(audience || language);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Plantilla copiada");
    } catch {
      toast.error("No se pudo copiar");
    }
  }

  function refresh() {
    invalidateCatalog("templates"); // el panel de mensaje de cada prospecto verá los cambios
    void reload();
  }

  const newButton = (
    <Button onClick={() => setEditing("new")} className="bg-brand-strong text-white hover:bg-brand-strong-hover">
      <Plus /> Nueva plantilla
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Plantillas"
        description="Mensajes base para el contacto en frío. En cada prospecto, el generador con IA toma la plantilla como guía y la personaliza con sus datos; lo que quede entre [corchetes] se completa antes de enviar."
        actions={
          <>
            <SelectField aria-label="Audiencia" className="w-44" value={audience} onChange={setAudience} placeholder="Todas las audiencias" options={audiences.map((a) => ({ value: a, label: AUDIENCE_LABEL[a] ?? a }))} />
            <SelectField aria-label="Idioma" className="w-36" value={language} onChange={setLanguage} placeholder="Todos los idiomas" options={languages.map((l) => ({ value: l, label: LANGUAGE_LABEL[l] ?? l }))} />
            {newButton}
          </>
        }
      />
      {error && !data ? (
        <ErrorState onRetry={reload} />
      ) : loading ? (
        <ListSkeleton rows={4} />
      ) : templates.length === 0 ? (
        <EmptyState
          title="No hay plantillas"
          description={filtered ? "Ninguna coincide con los filtros." : "Crea el primer mensaje base para el contacto en frío."}
          action={filtered ? undefined : newButton}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {templates.map((t) => (
            <Card key={t.id} size="sm">
              <CardHeader>
                <CardTitle>{t.name}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  {AUDIENCE_LABEL[t.audience] ?? t.audience} · {LANGUAGE_LABEL[t.language] ?? t.language}
                </p>
                <CardAction className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => copy(t.body)}>
                    <Copy /> Copiar
                  </Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => setEditing(t)} aria-label={`Editar plantilla ${t.name}`}>
                    <Pencil />
                  </Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => setToDelete(t)} aria-label={`Eliminar plantilla ${t.name}`}>
                    <Trash2 />
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed">
                  <PlaceholderText text={t.body} />
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <TemplateDialog template={editing} onClose={() => setEditing(null)} onSaved={refresh} />

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="¿Eliminar plantilla?"
        description={toDelete ? `Se eliminará “${toDelete.name}”. No se puede deshacer.` : undefined}
        onConfirm={async () => {
          if (!toDelete) return;
          const ok = await mutate(() => api.deleteTemplate(toDelete.id), "Plantilla eliminada");
          if (ok) refresh();
        }}
      />
    </>
  );
}
