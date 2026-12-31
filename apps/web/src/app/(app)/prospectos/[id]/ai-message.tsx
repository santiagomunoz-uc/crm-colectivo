"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CheckCheck, Copy, Loader2, Mail, MessageCircle, RefreshCw, Send, Sparkles, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { AiEngineStatus } from "@/components/crm/ai-engine-status";
import { PreferredEngineLink } from "@/components/crm/ai-engine-prefs";
import { Field, SelectField, toOptions } from "@/components/crm/field";
import { mutate } from "@/hooks/use-api";
import { useCurrentMember } from "@/hooks/use-catalogs";
import { api, ApiError, describeError } from "@/lib/api";
import { AUDIENCE_LABEL, CHANNEL_LABEL, LANGUAGE_LABEL, MESSAGE_STEP_LABEL } from "@/lib/labels";
import { defaultStep, mailtoUrl, pendingPlaceholders, toTemplateLanguage, whatsappUrl, wordCount, wordLimit } from "@/lib/message";
import { OUTREACH_DISCLAIMER, ruleForCountry } from "@/lib/outreach-rules";
import {
  CONTACT_CHANNELS,
  MESSAGE_STEPS,
  TEMPLATE_LANGUAGES,
  type AccountDetail,
  type AiJobProgress,
  type ContactChannel,
  type GenerateMessageInput,
  type GeneratedMessage,
  type MessageStep,
  type MessageTemplate,
  type TemplateLanguage,
} from "@/lib/types";

export const INSTRUCTIONS_MAX = 500;
const SUMMARY_MAX = 280;

type GenError = { status: number; message: string };

export const GENERATING_TEXT = "Generando…";
export const QUEUED_TEXT = "En cola: esperando al worker…";
export const WORKING_TEXT = "La IA está trabajando en el PC del colectivo…";
export const CANCELED_TEXT = "Dejaste de esperar el mensaje. El worker puede terminarlo igual, pero no se mostrará aquí.";

/** 75 → "1:15" */
function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Contacto al que se le escribe: el que decide primero, luego cualquiera. */
function pickContact(account: AccountDetail) {
  const contacts = account.contacts ?? [];
  return contacts.find((c) => c.is_decision_maker) ?? contacts[0] ?? null;
}

export function AiMessage({
  account,
  templates,
  templatesLoading,
  onChanged,
  onUseManual,
  active = true,
}: {
  account: AccountDetail;
  templates: MessageTemplate[];
  templatesLoading: boolean;
  onChanged?: () => void;
  onUseManual: () => void;
  /** Pestaña visible: solo entonces se consulta el estado del motor */
  active?: boolean;
}) {
  const { member: me } = useCurrentMember();
  const [step, setStep] = useState<MessageStep>(() => defaultStep(account.status));
  const [channel, setChannel] = useState<ContactChannel>(() => account.channel ?? "correo");
  const [language, setLanguage] = useState<TemplateLanguage>(() => toTemplateLanguage(account.language));
  const [templateId, setTemplateId] = useState("");
  const [instructions, setInstructions] = useState("");

  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<AiJobProgress | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [canceled, setCanceled] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const [error, setError] = useState<GenError | null>(null);
  const [result, setResult] = useState<GeneratedMessage | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [registering, setRegistering] = useState(false);
  const [registered, setRegistered] = useState(false);
  const [moving, setMoving] = useState(false);

  const guideOptions = useMemo(() => templates.filter((t) => t.language === language), [templates, language]);

  function changeLanguage(v: string) {
    const lang = v as TemplateLanguage;
    setLanguage(lang);
    // La plantilla guía debe ser del mismo idioma
    if (templateId && !templates.some((t) => t.id === templateId && t.language === lang)) setTemplateId("");
  }

  // Cronómetro mientras espera (no se anuncia)
  useEffect(() => {
    if (!generating) return;
    const start = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [generating]);

  // Al salir de la ficha se deja de esperar
  useEffect(() => () => controller.current?.abort(), []);

  async function generate() {
    const payload: GenerateMessageInput = { account_id: account.id, step, channel, language };
    if (templateId) payload.template_id = templateId;
    const extra = instructions.trim();
    if (extra) payload.instructions = extra.slice(0, INSTRUCTIONS_MAX);
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    setGenerating(true);
    setProgress(null);
    setCanceled(false);
    setError(null);
    try {
      const r = await api.generateMessage(payload, ctrl.signal, (s) => {
        if (!ctrl.signal.aborted) setProgress(s);
      });
      if (ctrl.signal.aborted) return;
      setResult(r);
      setSubject(r.subject ?? "");
      setBody(r.body);
      setRegistered(false);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setError({ status: e instanceof ApiError ? e.status : 0, message: describeError(e) });
    } finally {
      if (controller.current === ctrl) {
        controller.current = null;
        setGenerating(false);
        setProgress(null);
      }
    }
  }

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setGenerating(false);
    setProgress(null);
    setCanceled(true);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(body);
      toast.success("Mensaje copiado");
    } catch {
      toast.error("No se pudo copiar. Selecciona el texto y cópialo a mano.");
    }
  }

  async function register() {
    if (!result) return;
    setRegistering(true);
    const ok = await mutate(
      () =>
        api.createActivity({
          account_id: account.id,
          member_id: me?.id,
          type: "mensaje",
          channel: result.channel,
          summary: body.trim().slice(0, SUMMARY_MAX),
        }),
      "Mensaje registrado en la actividad",
    );
    setRegistering(false);
    if (ok) {
      setRegistered(true);
      onChanged?.();
    }
  }

  async function markContacted() {
    setMoving(true);
    const ok = await mutate(
      () => api.changeAccountStatus(account.id, { status: "contactado", member_id: me?.id }),
      "Estado: Contactado",
    );
    setMoving(false);
    if (ok) onChanged?.();
  }

  const contact = pickContact(account);
  const email = account.email ?? contact?.email ?? account.contacts?.find((c) => c.email)?.email ?? null;
  const phone = account.phone ?? contact?.phone ?? account.contacts?.find((c) => c.phone)?.phone ?? null;
  const resultChannel = result?.channel ?? channel;
  const isEmail = resultChannel === "correo";
  const pending = result ? pendingPlaceholders(result.missing ?? [], isEmail ? subject : null, body) : [];
  const words = wordCount(body);
  const limit = wordLimit(resultChannel);
  const wa = result ? whatsappUrl(phone, body, account.country) : null;
  const rule = ruleForCountry(account.country);
  const notConfigured = error?.status === 503;
  const retryable = !!error && ![400, 404, 429, 503].includes(error.status);
  const status = generating
    ? progress === "pendiente"
      ? QUEUED_TEXT
      : progress === "en_proceso"
        ? WORKING_TEXT
        : GENERATING_TEXT
    : canceled
      ? CANCELED_TEXT
      : result && !error
        ? "Mensaje listo para revisar"
        : "";

  return (
    <div className="space-y-3">
      <AiEngineStatus active={active} />
      <PreferredEngineLink kind="mensaje" active={active} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label="Paso">
          <SelectField value={step} onChange={(v) => setStep(v as MessageStep)} options={toOptions(MESSAGE_STEP_LABEL, MESSAGE_STEPS)} />
        </Field>
        <Field label="Canal">
          <SelectField value={channel} onChange={(v) => setChannel(v as ContactChannel)} options={toOptions(CHANNEL_LABEL, CONTACT_CHANNELS)} />
        </Field>
        <Field label="Idioma">
          <SelectField value={language} onChange={changeLanguage} options={TEMPLATE_LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABEL[l] }))} />
        </Field>
        <Field label="Plantilla guía">
          <SelectField
            value={templateId}
            onChange={setTemplateId}
            placeholder={templatesLoading ? "Cargando plantillas…" : guideOptions.length ? "Sin plantilla (opcional)" : "No hay plantillas en este idioma"}
            options={guideOptions.map((t) => ({ value: t.id, label: `${t.name} · ${AUDIENCE_LABEL[t.audience] ?? t.audience}` }))}
          />
        </Field>
      </div>
      <Field
        label="Instrucciones extra (opcional)"
        hint={
          <span className="tabular-nums">
            {instructions.length}/{INSTRUCTIONS_MAX}
          </span>
        }
      >
        <Textarea
          rows={2}
          maxLength={INSTRUCTIONS_MAX}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value.slice(0, INSTRUCTIONS_MAX))}
          placeholder="Ej.: menciona que estuvimos en su planta en Tocancipá; tono más formal."
          className="text-sm"
        />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          onClick={generate}
          disabled={generating}
          aria-busy={generating || undefined}
          className="bg-brand-strong text-white hover:bg-brand-strong-hover"
        >
          {generating ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />} Generar mensaje
        </Button>
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {status}
        </p>
      </div>

      {generating && (
        <div className="space-y-1.5 rounded-md border bg-muted/40 p-2.5" aria-busy="true">
          <div className="flex flex-wrap items-center gap-2">
            <Loader2 className="size-4 animate-spin text-brand-text" aria-hidden />
            <span className="text-xs tabular-nums text-muted-foreground">Tiempo: {clock(elapsed)}</span>
            <Button type="button" variant="outline" size="sm" onClick={cancel} className="ml-auto">
              <X aria-hidden /> Cancelar
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Cancelar solo deja de esperar aquí: si el trabajo ya está en la cola, el worker puede terminarlo igual.
          </p>
        </div>
      )}

      {error &&
        (notConfigured ? (
          <div role="alert" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-950">
            <p className="font-medium">El generador con IA no está configurado.</p>
            <p className="text-xs">
              Un administrador debe definir <code className="font-mono">ANTHROPIC_API_KEY</code> en el servidor de la API. Mientras tanto
              puedes redactar con una plantilla.
            </p>
            <Button type="button" size="sm" variant="outline" onClick={onUseManual}>
              Usar plantilla manual <ArrowRight aria-hidden />
            </Button>
          </div>
        ) : (
          <div role="alert" className="flex flex-wrap items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-sm text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1">{error.message}</p>
            {retryable && !generating && (
              <Button type="button" size="sm" variant="outline" onClick={generate}>
                <RefreshCw aria-hidden /> Intentar de nuevo
              </Button>
            )}
          </div>
        ))}

      {generating && !result && (
        <div className="space-y-2" aria-hidden>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}

      {result && (
        <section aria-label="Mensaje generado" className="space-y-2 border-t pt-3" aria-busy={generating || undefined}>
          <p className="inline-flex items-center gap-1 rounded-md bg-brand/10 px-1.5 py-0.5 text-xs font-medium text-brand-text">
            <Sparkles className="size-3" aria-hidden /> Generado con IA · revisa antes de enviar
          </p>
          {isEmail && (
            <Field label="Asunto">
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </Field>
          )}
          <Field
            label="Cuerpo del mensaje"
            hint={
              <span className={words > limit ? "font-medium text-amber-800" : undefined}>
                {words} {words === 1 ? "palabra" : "palabras"} · máx. {limit} para {CHANNEL_LABEL[resultChannel].toLowerCase()}
              </span>
            }
          >
            <Textarea rows={10} value={body} onChange={(e) => setBody(e.target.value)} className="text-sm" />
          </Field>

          {pending.length > 0 && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950" data-testid="pending-placeholders">
              <p className="font-medium">Completa antes de enviar:</p>
              <ul className="mt-1 flex flex-wrap gap-1">
                {pending.map((p) => (
                  <li key={p}>
                    <mark className="rounded bg-brand/15 px-1 font-medium text-brand-text">{p}</mark>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {rule && (
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{rule.countries}:</span> {rule.how}
              {rule.care ? ` · ${rule.care}` : ""}. <span className="italic">{OUTREACH_DISCLAIMER}.</span>
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={copy} disabled={!body.trim()}>
              <Copy /> Copiar
            </Button>
            <Button size="sm" variant="outline" render={<a href={mailtoUrl(email, isEmail ? subject : null, body)} />} nativeButton={false}>
              <Mail /> Abrir en correo
            </Button>
            {wa && (
              <Button size="sm" variant="outline" render={<a href={wa} target="_blank" rel="noreferrer" />} nativeButton={false}>
                <MessageCircle /> Abrir en WhatsApp
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={generate} disabled={generating} aria-busy={generating || undefined}>
              {generating ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw />} Regenerar
            </Button>
            <Button size="sm" variant="outline" onClick={register} disabled={registering || registered || !body.trim()} aria-busy={registering || undefined}>
              {registering ? <Loader2 className="animate-spin" aria-hidden /> : registered ? <CheckCheck /> : <Send />}
              {registered ? "Registrado" : "Registrar como enviado"}
            </Button>
          </div>

          {registered && account.status === "frio" && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2 text-xs">
              <p className="flex-1">Recuerda mover el estado a Contactado (programa el seguimiento del día 3).</p>
              <Button size="sm" variant="outline" onClick={markContacted} disabled={moving} aria-busy={moving || undefined}>
                {moving && <Loader2 className="animate-spin" aria-hidden />} Mover a Contactado
              </Button>
            </div>
          )}
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        El mensaje no se envía ni se guarda solo: revísalo, edítalo, envíalo tú y luego regístralo.
      </p>
    </div>
  );
}
