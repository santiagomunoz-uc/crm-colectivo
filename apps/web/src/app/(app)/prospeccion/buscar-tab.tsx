"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ban, CircleCheck, ExternalLink, Loader2, Mail, Phone, RefreshCw, ScanSearch, Search, SquarePen, TriangleAlert, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { AiEngineStatus } from "@/components/crm/ai-engine-status";
import { PreferredEngineLink } from "@/components/crm/ai-engine-prefs";
import { Field, SelectField, toOptions } from "@/components/crm/field";
import { DuplicateItem } from "@/components/crm/qualification";
import { EmptyState } from "@/components/crm/states";
import { mutate } from "@/hooks/use-api";
import { useCurrentMember, useMembers, useServiceLines } from "@/hooks/use-catalogs";
import { api, ApiError, describeError } from "@/lib/api";
import { ensureUrl } from "@/lib/format";
import { ACCOUNT_KIND_LABEL } from "@/lib/labels";
import {
  AI_SEARCH_SOURCE,
  CONFIDENCE_LABEL,
  SEARCH_DAILY_LIMIT,
  groupSearchExamples,
  SEARCH_QUERY_MAX,
  SEARCH_QUERY_MIN,
  SEARCH_RESULTS_DEFAULT,
  SEARCH_RESULTS_MAX,
  SEARCH_RESULTS_MIN,
  candidateToAccountInput,
  hasContact,
  isCleanCandidate,
} from "@/lib/prospecting";
import {
  SEARCH_REGIONS,
  type AccountKind,
  type AiJobProgress,
  type CandidateConfidence,
  type ImportResponse,
  type ProspectCandidate,
  type ProspectSearchInput,
  type ProspectSearchResponse,
  type SearchQuota,
  type SearchRegion,
  type ServiceLine,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { ImportReviewTable, countResults, countsText, notifyBatchesChanged } from "./import-review";

export const SEARCHING_TEXT = "Buscando en internet… puede tardar hasta 7 minutos";
export const SEARCH_QUEUED_TEXT = "En cola: esperando al worker…";
const FILE_NAME_MAX = 120;

const RESULT_COUNT_OPTIONS = Array.from({ length: SEARCH_RESULTS_MAX - SEARCH_RESULTS_MIN + 1 }, (_, i) => {
  const n = SEARCH_RESULTS_MIN + i;
  return { value: String(n), label: `${n} resultados` };
});

const CONFIDENCE_STYLE: Record<CandidateConfidence, string> = {
  alta: "bg-green-100 text-green-800",
  media: "bg-amber-100 text-amber-900",
  baja: "bg-muted text-foreground",
};

type SearchError = { status: number; message: string };

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** 75 → "1:15" */
function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function BuscarTab({ active = true }: { active?: boolean } = {}) {
  const { members } = useMembers();
  const { lines } = useServiceLines();
  const { member: me } = useCurrentMember();
  const exampleGroups = useMemo(() => groupSearchExamples(lines, me?.role), [lines, me?.role]);

  // Formulario
  const [query, setQuery] = useState("");
  const [queryError, setQueryError] = useState<string | null>(null);
  const [region, setRegion] = useState("");
  const [kind, setKind] = useState("");
  const [lineId, setLineId] = useState("");
  const [maxResults, setMaxResults] = useState(String(SEARCH_RESULTS_DEFAULT));
  const queryRef = useRef<HTMLTextAreaElement>(null);

  // Cupo diario (sin toast si falla: la API igual lo hace cumplir)
  const [quota, setQuota] = useState<SearchQuota | null>(null);
  const loadQuota = useCallback(async () => {
    try {
      setQuota(await api.searchQuota());
    } catch {
      /* sin cupo visible; el servidor responde 429 si ya no quedan */
    }
  }, []);
  useEffect(() => {
    void loadQuota();
  }, [loadQuota]);

  // Búsqueda (larga: hasta ~5 min con el motor CLI)
  const [searching, setSearching] = useState(false);
  const [progress, setProgress] = useState<AiJobProgress | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<SearchError | null>(null);
  const [canceled, setCanceled] = useState(false);
  const [result, setResult] = useState<ProspectSearchResponse | null>(null);
  const [lastBody, setLastBody] = useState<ProspectSearchInput | null>(null);
  const controller = useRef<AbortController | null>(null);

  // Selección e importación
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [imported, setImported] = useState<Set<number>>(() => new Set());
  const [ownerId, setOwnerId] = useState("");
  const ownerTouched = useRef(false);
  const [review, setReview] = useState<{ key: string; res: ImportResponse } | null>(null);
  const [busy, setBusy] = useState<"review" | "commit" | null>(null);
  const [done, setDone] = useState<{ created: number; skipped: number } | null>(null);

  // Responsable por defecto = integrante actual
  useEffect(() => {
    if (me && !ownerTouched.current) setOwnerId((o) => o || me.id);
  }, [me]);

  // Cronómetro mientras busca
  useEffect(() => {
    if (!searching) return;
    const start = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [searching]);

  // Al salir de la página se corta la petición
  useEffect(() => () => controller.current?.abort(), []);

  const limit = quota?.limit ?? SEARCH_DAILY_LIMIT;
  const exhausted = quota !== null && quota.remaining_today <= 0;

  function buildBody(): ProspectSearchInput | null {
    const q = query.trim();
    if (q.length < SEARCH_QUERY_MIN) {
      setQueryError(`Escribe al menos ${SEARCH_QUERY_MIN} caracteres: qué tipo de cliente, dónde y qué señal buscas.`);
      queryRef.current?.focus();
      return null;
    }
    const body: ProspectSearchInput = { query: q.slice(0, SEARCH_QUERY_MAX), max_results: Number(maxResults) };
    if (region) body.region = region as SearchRegion;
    if (kind) body.kind = kind as AccountKind;
    if (lineId) body.service_line_id = Number(lineId);
    return body;
  }

  async function search(body: ProspectSearchInput) {
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    setLastBody(body);
    setSearching(true);
    setProgress(null);
    setError(null);
    setCanceled(false);
    try {
      const res = await api.searchProspects(body, ctrl.signal, (s) => {
        if (!ctrl.signal.aborted) setProgress(s);
      });
      if (ctrl.signal.aborted) return;
      setResult(res);
      setSelected(new Set(res.candidates.filter(isCleanCandidate).map((c) => c.index)));
      setImported(new Set());
      setReview(null);
      setDone(null);
      setQuota((q) => ({ limit: q?.limit ?? SEARCH_DAILY_LIMIT, used: (q?.limit ?? SEARCH_DAILY_LIMIT) - res.remaining_today, remaining_today: res.remaining_today }));
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setError({ status: e instanceof ApiError ? e.status : 0, message: describeError(e) });
    } finally {
      if (controller.current === ctrl) {
        controller.current = null;
        setSearching(false);
        setProgress(null);
      }
      void loadQuota();
    }
  }

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setSearching(false);
    setProgress(null);
    setCanceled(true);
  }

  // Filas a importar (en el orden de los resultados)
  const chosen = useMemo(
    () => (result?.candidates ?? []).filter((c) => selected.has(c.index) && !imported.has(c.index) && !c.duplicate),
    [result, selected, imported],
  );
  const rows = useMemo(() => chosen.map((c) => candidateToAccountInput(c, ownerId)), [chosen, ownerId]);
  const requestKey = JSON.stringify(rows);
  const current = review && review.key === requestKey ? review.res : null;
  const counts = useMemo(() => countResults(current?.rows), [current]);
  const fileName = (result?.query ?? "").slice(0, FILE_NAME_MAX) || undefined;

  const selectable = (c: ProspectCandidate) => !c.duplicate && !imported.has(c.index);
  const clean = (result?.candidates ?? []).filter((c) => selectable(c) && isCleanCandidate(c));

  function toggle(index: number, on: boolean) {
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  async function doReview() {
    if (rows.length === 0) return;
    setBusy("review");
    const res = await mutate(() => api.importProspects({ source: AI_SEARCH_SOURCE, file_name: fileName, dry_run: true, rows }));
    setBusy(null);
    if (res) setReview({ key: requestKey, res });
  }

  async function doCommit() {
    if (!current) return;
    setBusy("commit");
    const res = await mutate(() => api.importProspects({ source: AI_SEARCH_SOURCE, file_name: fileName, dry_run: false, rows }));
    setBusy(null);
    if (!res) return;
    toast.success(
      `${res.created} ${plural(res.created, "prospecto creado", "prospectos creados")} · ${res.skipped} ${plural(res.skipped, "omitido", "omitidos")}`,
    );
    const createdIdx = res.rows.filter((r) => r.result === "nuevo").map((r) => chosen[r.index]?.index).filter((i): i is number => i != null);
    setImported((s) => new Set([...s, ...createdIdx]));
    setSelected(new Set());
    setReview(null);
    setDone({ created: res.created, skipped: res.skipped });
    notifyBatchesChanged();
  }

  const status = searching
    ? progress === "pendiente"
      ? SEARCH_QUEUED_TEXT
      : SEARCHING_TEXT
    : canceled
      ? "Búsqueda cancelada. Si ya había empezado, cuenta para el límite de hoy."
      : result && !error
        ? `${result.candidates.length} ${plural(result.candidates.length, "prospecto encontrado", "prospectos encontrados")}`
        : "";

  return (
    <div className="space-y-3">
      <Card size="sm" className="max-w-4xl">
        <CardHeader>
          <CardTitle>Buscar prospectos en internet</CardTitle>
          <CardDescription>
            La IA busca en SECOP II, TED, USAspending, Contracts Finder, Workana, Freelancer.com y directorios. Nada se guarda hasta que lo revises e
            importes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <AiEngineStatus active={active} />
          <PreferredEngineLink kind="busqueda" active={active} />
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (searching || exhausted) return;
              const body = buildBody();
              if (body) void search(body);
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <Field
              label="¿Qué tipo de cliente buscas?"
              htmlFor="search-query"
              className="sm:col-span-2 lg:col-span-4"
              error={queryError}
              hint={
                <span className="tabular-nums">
                  {query.length}/{SEARCH_QUERY_MAX}
                </span>
              }
            >
              <Textarea
                id="search-query"
                ref={queryRef}
                rows={2}
                maxLength={SEARCH_QUERY_MAX}
                value={query}
                placeholder="Sector + dónde + señal de compra. Ej.: metalmecánicas en Medellín que ganaron contratos este mes"
                onChange={(e) => {
                  const v = e.target.value.slice(0, SEARCH_QUERY_MAX);
                  setQuery(v);
                  if (v.trim().length >= SEARCH_QUERY_MIN) setQueryError(null);
                }}
                className="text-sm"
              />
            </Field>
            <div className="flex flex-col gap-2 sm:col-span-2 lg:col-span-4" role="group" aria-label="Ejemplos de búsqueda por línea">
              <p className="text-xs text-muted-foreground">Ejemplos por línea (al elegir uno se fija también la línea de servicio):</p>
              {exampleGroups.map(({ line, examples }) => (
                <div key={line.id} className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Ejemplos de ${line.name}`}>
                  <span className="text-xs font-medium text-foreground">{line.name}:</span>
                  {examples.map((ex) => (
                    <Button
                      key={ex.query}
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-auto min-h-6 whitespace-normal py-1 text-left font-normal"
                      onClick={() => {
                        setQuery(ex.query);
                        setQueryError(null);
                        setLineId(String(ex.line_id));
                        setKind(ex.kind ?? "");
                        queryRef.current?.focus();
                      }}
                    >
                      {ex.query}
                    </Button>
                  ))}
                </div>
              ))}
            </div>
            <Field label="Región">
              <SelectField value={region} onChange={setRegion} placeholder="Cualquier región" options={SEARCH_REGIONS.map((r) => ({ value: r, label: r }))} />
            </Field>
            <Field label="Tipo">
              <SelectField value={kind} onChange={setKind} placeholder="Empresas y proyectos" options={toOptions(ACCOUNT_KIND_LABEL)} />
            </Field>
            <Field label="Línea de servicio">
              <SelectField value={lineId} onChange={setLineId} placeholder="Cualquier línea" options={lines.map((l) => ({ value: String(l.id), label: l.name }))} />
            </Field>
            <Field label="Cantidad">
              <SelectField value={maxResults} onChange={setMaxResults} options={RESULT_COUNT_OPTIONS} />
            </Field>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:col-span-2 lg:col-span-4">
              <Button
                type="submit"
                disabled={searching || exhausted}
                aria-busy={searching || undefined}
                aria-describedby={exhausted ? "search-quota-out" : undefined}
                className="bg-brand-strong text-white hover:bg-brand-strong-hover"
              >
                {searching ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />} Buscar en internet
              </Button>
              <p className="text-xs text-muted-foreground" data-testid="search-quota">
                {quota
                  ? `Te quedan ${Math.max(0, quota.remaining_today)} de ${limit} ${plural(limit, "búsqueda", "búsquedas")} hoy`
                  : `Máximo ${limit} búsquedas por persona al día`}
              </p>
            </div>
            {exhausted && (
              <p id="search-quota-out" className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950 sm:col-span-2 lg:col-span-4">
                Ya usaste las {limit} búsquedas de hoy. El cupo se renueva mañana (hora de Bogotá). Mientras tanto puedes buscar a mano desde{" "}
                <Link href="/prospeccion?tab=fuentes" className="font-medium underline underline-offset-2">
                  Fuentes
                </Link>
                .
              </p>
            )}
            <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
              Busca solo empresas y oportunidades públicas; cada resultado trae el enlace donde se encontró. Revisa antes de importar.
            </p>
          </form>
        </CardContent>
      </Card>

      {/* Región viva única: anuncia inicio, fin o cancelación (el cronómetro no se anuncia) */}
      <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-sm empty:hidden">
        {status}
      </p>

      {searching && (
        <Card size="sm" aria-busy="true">
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Loader2 className="size-5 animate-spin text-brand-text" aria-hidden />
              <p className="text-sm">
                {progress === "pendiente"
                  ? "Esperando a que el worker del colectivo tome la búsqueda."
                  : "Revisando portales de contratos, plataformas y directorios."}{" "}
                <span className="tabular-nums text-muted-foreground">Tiempo: {clock(elapsed)}</span>
              </p>
              <Button type="button" variant="outline" size="sm" onClick={cancel} className="ml-auto">
                <X aria-hidden /> Cancelar búsqueda
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Cancelar solo deja de esperar aquí: el trabajo puede terminar en el worker y la búsqueda igual cuenta para el límite de hoy.
            </p>
            <div className="space-y-2" aria-hidden>
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </div>
          </CardContent>
        </Card>
      )}

      {!searching && error && <SearchErrorBox error={error} onRetry={lastBody ? () => void search(lastBody) : undefined} />}

      {!searching && result && !error && (
        <section aria-label="Resultados de la búsqueda" className="space-y-3" aria-busy={busy !== null || undefined}>
          {result.candidates.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No encontramos prospectos con esa búsqueda"
              description="Prueba algo más específico: sector + país o ciudad + una señal de compra (p. ej. «ganaron contratos en SECOP este mes» o «proyectos abiertos en Workana»)."
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs text-muted-foreground">
                  «{result.query}» · {result.searches_used} {plural(result.searches_used, "búsqueda web", "búsquedas web")} · {selected.size}{" "}
                  {plural(selected.size, "seleccionado", "seleccionados")}
                </p>
                <div className="ml-auto flex gap-2">
                  <Button type="button" size="xs" variant="outline" disabled={clean.length === 0} onClick={() => setSelected(new Set(clean.map((c) => c.index)))}>
                    Seleccionar todos los válidos
                  </Button>
                  <Button type="button" size="xs" variant="ghost" disabled={selected.size === 0} onClick={() => setSelected(new Set())}>
                    Quitar selección
                  </Button>
                </div>
              </div>
              <ul className="space-y-2">
                {result.candidates.map((c) => (
                  <CandidateCard
                    key={c.index}
                    c={c}
                    lines={lines}
                    checked={selected.has(c.index) && selectable(c)}
                    disabled={!selectable(c) || busy !== null}
                    imported={imported.has(c.index)}
                    onToggle={(on) => toggle(c.index, on)}
                  />
                ))}
              </ul>

              <Card size="sm">
                <CardHeader>
                  <CardTitle>Importar seleccionados</CardTitle>
                  <CardDescription>
                    Entran «En frío» con fuente «{AI_SEARCH_SOURCE}» y el enlace de la evidencia. Revisar vuelve a comprobar duplicados y no guarda nada.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label="Responsable de los seleccionados" className="w-full sm:w-72">
                      <SelectField
                        value={ownerId}
                        onChange={(v) => {
                          ownerTouched.current = true;
                          setOwnerId(v);
                        }}
                        placeholder="Sin asignar"
                        options={members.map((m) => ({ value: m.id, label: `${m.code} · ${m.full_name}` }))}
                      />
                    </Field>
                    <Button type="button" onClick={doReview} disabled={busy !== null || rows.length === 0} aria-busy={busy === "review" || undefined}>
                      {busy === "review" ? <Loader2 className="animate-spin" aria-hidden /> : <ScanSearch aria-hidden />} Revisar e importar ({rows.length})
                    </Button>
                  </div>

                  {current && (
                    <div className="space-y-3 border-t pt-3">
                      <p role="status" className="text-sm font-medium">
                        {countsText(counts)}
                      </p>
                      <ImportReviewTable rows={current.rows} nameOf={(i) => rows[i]?.name} />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          onClick={doCommit}
                          disabled={busy !== null || counts.nuevo === 0}
                          aria-busy={busy === "commit" || undefined}
                          className="bg-brand-strong text-white hover:bg-brand-strong-hover"
                        >
                          {busy === "commit" ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} Importar {counts.nuevo}{" "}
                          {plural(counts.nuevo, "nuevo", "nuevos")}
                        </Button>
                        <span className="text-xs text-muted-foreground">Los duplicados e inválidos no se crean.</span>
                      </div>
                    </div>
                  )}

                  {done && (
                    <p role="status" className="flex flex-wrap items-center gap-1.5 text-sm">
                      <CircleCheck className="size-4 text-green-700" aria-hidden />
                      Importados {done.created}, omitidos {done.skipped}.
                      <Link href="/prospectos?status=frio" className="font-medium text-brand-text underline underline-offset-2">
                        Ver prospectos en frío
                      </Link>
                      ·
                      <Link href="/prospeccion?tab=importar" className="font-medium text-brand-text underline underline-offset-2">
                        Ver el lote en Importar
                      </Link>
                    </p>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function SearchErrorBox({ error, onRetry }: { error: SearchError; onRetry?: () => void }) {
  if (error.status === 503) {
    return (
      <div role="alert" className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-950">
        <p className="font-medium">La búsqueda con IA no está configurada.</p>
        <p className="text-xs">
          Un administrador debe definir <code className="font-mono">ANTHROPIC_API_KEY</code> en el servidor de la API. Mientras tanto puedes buscar a mano
          desde{" "}
          <Link href="/prospeccion?tab=fuentes" className="font-medium underline underline-offset-2">
            Fuentes
          </Link>{" "}
          y cargar lo que encuentres en Agregar o Importar.
        </p>
      </div>
    );
  }
  const retry = error.status !== 429 && error.status !== 400 && onRetry;
  return (
    <div role="alert" className="flex flex-wrap items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-sm text-destructive">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">{error.message}</p>
      {retry && (
        <Button type="button" size="sm" variant="outline" onClick={retry}>
          <RefreshCw aria-hidden /> Intentar de nuevo
        </Button>
      )}
    </div>
  );
}

function CandidateCard({
  c,
  lines,
  checked,
  disabled,
  imported,
  onToggle,
}: {
  c: ProspectCandidate;
  lines: ServiceLine[];
  checked: boolean;
  disabled: boolean;
  imported: boolean;
  onToggle: (on: boolean) => void;
}) {
  const site = ensureUrl(c.website);
  const line = c.service_line_id != null ? lines.find((l) => l.id === c.service_line_id) : undefined;
  const place = [c.city, c.country].filter(Boolean).join(", ");
  return (
    <li
      className={cn(
        "flex gap-3 rounded-lg border bg-card p-3",
        checked && "border-brand/60 bg-brand/5",
        (c.duplicate || imported) && "bg-muted/40",
      )}
      data-testid="candidate"
    >
      {/* Área de toque amplia alrededor de la casilla */}
      <label className="-m-1.5 flex shrink-0 cursor-pointer items-start p-1.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11 has-disabled:cursor-not-allowed">
        <Checkbox checked={checked} disabled={disabled} onCheckedChange={(v) => onToggle(v === true)} aria-label={`Incluir ${c.name}`} className="mt-0.5" />
      </label>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {site ? (
            <a href={site} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-text underline-offset-2 hover:underline">
              {c.name}
              <span className="sr-only"> (sitio web, pestaña nueva)</span>
            </a>
          ) : (
            <span className="font-medium">{c.name}</span>
          )}
          <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs">{ACCOUNT_KIND_LABEL[c.kind] ?? c.kind}</span>
          <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-semibold", CONFIDENCE_STYLE[c.confidence])}>{CONFIDENCE_LABEL[c.confidence] ?? c.confidence}</span>
          {imported && (
            <span className="inline-flex items-center gap-1 rounded-md bg-green-100 px-1.5 py-0.5 text-xs font-semibold text-green-800">
              <CircleCheck className="size-3.5" aria-hidden /> Importado
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{[place, c.sector, line?.name].filter(Boolean).join(" · ") || "—"}</p>
        <p className="text-sm">
          <span className="font-medium">Por qué:</span> {c.signal}
        </p>
        {c.recent_award && (
          <p className="text-xs">
            <span className="font-medium">Contrato:</span> {c.recent_award}
          </p>
        )}
        <p className="text-sm">
          <span className="font-medium">Qué ofrecerle:</span> {c.offer}
        </p>
        {c.kind === "empresa" &&
          (hasContact(c) ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" aria-label={`Contacto de ${c.name}`}>
              {c.email && (
                <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 font-medium text-brand-text underline-offset-2 hover:underline pointer-coarse:min-h-11">
                  <Mail className="size-3.5" aria-hidden /> {c.email}
                </a>
              )}
              {c.phone && (
                <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 font-medium text-brand-text underline-offset-2 hover:underline pointer-coarse:min-h-11">
                  <Phone className="size-3.5" aria-hidden /> {c.phone}
                </a>
              )}
              {c.contact_url && (
                <a href={c.contact_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-text underline-offset-2 hover:underline pointer-coarse:min-h-11">
                  <SquarePen className="size-3.5" aria-hidden /> Formulario de contacto
                  <span className="sr-only"> (pestaña nueva)</span>
                </a>
              )}
            </p>
          ) : (
            <p className="flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-950">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>Sin contacto: la búsqueda no encontró correo, teléfono ni formulario de la empresa. Si lo importas, complétalo antes de escribirle.</span>
            </p>
          ))}
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>Fuente: {c.source}</span>
          <a
            href={c.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-brand-text underline underline-offset-2 pointer-coarse:min-h-11"
          >
            Ver evidencia <ExternalLink className="size-3" aria-hidden />
            <span className="sr-only">
              {" "}
              de {c.name} en {c.source} (pestaña nueva)
            </span>
          </a>
        </p>
        {c.duplicate && (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-950">
            <DuplicateItem dup={c.duplicate} /> · no se importa
          </p>
        )}
        {c.conflict_hint && (
          <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1 text-xs text-destructive">
            <Ban className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              Posible conflicto de interés: {c.conflict_hint}. Si lo incluyes, entra marcado con conflicto y no se contacta.
            </span>
          </p>
        )}
      </div>
    </li>
  );
}
