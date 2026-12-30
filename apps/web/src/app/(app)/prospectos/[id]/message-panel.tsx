"use client";

import { useEffect, useMemo, useState } from "react";
import { Copy, ExternalLink, FileText, Globe, Mail, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/crm/field";
import { useTemplates } from "@/hooks/use-catalogs";
import { ensureUrl } from "@/lib/format";
import { AUDIENCE_LABEL, LANGUAGE_LABEL } from "@/lib/labels";
import type { AccountDetail, MessageTemplate } from "@/lib/types";
import { AiMessage } from "./ai-message";

/** Reemplaza [empresa]/[company] y [proyecto]/[project]; [nombre]/[name] se deja para que lo complete quien escribe. */
export function fillTemplate(body: string, account: Pick<AccountDetail, "name" | "recent_award">): string {
  // Reemplazo con función: así "$&", "$1"… del nombre se insertan literales.
  let out = body.replace(/\[(empresa|company|firma|unternehmen)\]/gi, () => account.name);
  const award = account.recent_award;
  if (award) out = out.replace(/\[(proyecto|project|projekt)\]/gi, () => award);
  return out;
}

function pickDefault(templates: MessageTemplate[], account: AccountDetail): MessageTemplate | undefined {
  const lang = account.language ?? "es";
  const audience = account.kind === "proyecto_abierto" ? "proyecto_abierto" : null;
  return (
    (audience && templates.find((t) => t.audience === audience && t.language === lang)) ||
    (audience && templates.find((t) => t.audience === audience)) ||
    templates.find((t) => t.language === lang && t.audience !== "proyecto_abierto") ||
    templates[0]
  );
}

type Mode = "ia" | "manual";

/** Panel "Mensaje": generar con IA (por defecto) o redactar desde una plantilla. Ambas pestañas quedan montadas para no perder el texto. */
export function MessagePanel({ account, onChanged }: { account: AccountDetail; onChanged?: () => void }) {
  const { templates, loading } = useTemplates();
  const [mode, setMode] = useState<Mode>("ia");

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Mensaje</CardTitle>
      </CardHeader>
      <CardContent>
        <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
          <TabsList aria-label="Cómo redactar el mensaje" className="w-full">
            <TabsTrigger value="ia" className="px-3">
              <Sparkles aria-hidden /> Generar con IA
            </TabsTrigger>
            <TabsTrigger value="manual" className="px-3">
              <FileText aria-hidden /> Plantilla manual
            </TabsTrigger>
          </TabsList>
          <TabsContent value="ia" keepMounted className="pt-2">
            <AiMessage account={account} templates={templates} templatesLoading={loading} onChanged={onChanged} onUseManual={() => setMode("manual")} active={mode === "ia"} />
          </TabsContent>
          <TabsContent value="manual" keepMounted className="pt-2">
            <ManualMessage account={account} templates={templates} loading={loading} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

function ManualMessage({ account, templates, loading }: { account: AccountDetail; templates: MessageTemplate[]; loading: boolean }) {
  const [templateId, setTemplateId] = useState("");
  const [text, setText] = useState("");

  const selected = useMemo(() => templates.find((t) => t.id === templateId), [templates, templateId]);

  useEffect(() => {
    if (!templateId && templates.length > 0) {
      const def = pickDefault(templates, account);
      if (def) {
        setTemplateId(def.id);
        setText(fillTemplate(def.body, account));
      }
    }
  }, [templates, templateId, account]);

  function choose(id: string) {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    setText(t ? fillTemplate(t.body, account) : "");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Mensaje copiado");
    } catch {
      toast.error("No se pudo copiar. Selecciona el texto y cópialo a mano.");
    }
  }

  const primaryEmail = account.email ?? account.contacts.find((c) => c.email)?.email ?? null;
  const mailto = primaryEmail
    ? `mailto:${primaryEmail}?subject=${encodeURIComponent(selected?.name ?? account.name)}&body=${encodeURIComponent(text)}`
    : null;
  const website = ensureUrl(account.website);
  const platform = ensureUrl(account.platform_url);
  const pending = /\[(nombre|name)\]/i.test(text);

  return (
    <div className="space-y-2">
      <SelectField
        aria-label="Plantilla"
        value={templateId}
        onChange={choose}
        placeholder={loading ? "Cargando plantillas…" : templates.length ? "Elige una plantilla" : "No hay plantillas"}
        options={templates.map((t) => ({
          value: t.id,
          label: `${t.name} · ${AUDIENCE_LABEL[t.audience] ?? t.audience} · ${LANGUAGE_LABEL[t.language] ?? t.language}`,
        }))}
      />
      <Textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} className="text-sm" aria-label="Texto del mensaje" />
      {pending && <p className="text-xs text-amber-700">Completa [nombre] antes de enviarlo.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={copy} disabled={!text}>
          <Copy /> Copiar
        </Button>
        {mailto && (
          <Button size="sm" variant="outline" render={<a href={mailto} />} nativeButton={false}>
            <Mail /> Abrir correo
          </Button>
        )}
        {website && (
          <Button size="sm" variant="outline" render={<a href={website} target="_blank" rel="noreferrer" />} nativeButton={false}>
            <Globe /> Sitio web
          </Button>
        )}
        {platform && (
          <Button size="sm" variant="outline" render={<a href={platform} target="_blank" rel="noreferrer" />} nativeButton={false}>
            <ExternalLink /> {account.platform ?? "Plataforma"}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Nada se envía automáticamente: copia el texto o ábrelo en tu correo y regístralo luego en Actividad.
      </p>
    </div>
  );
}
