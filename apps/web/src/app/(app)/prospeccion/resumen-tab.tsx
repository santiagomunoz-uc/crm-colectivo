"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarClock, ExternalLink, Loader2, MessageSquareWarning, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { Meter } from "@/components/crm/meter";
import { EmptyState, ErrorState } from "@/components/crm/states";
import { mutate, useApi } from "@/hooks/use-api";
import { memberColor } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { ensureUrl, formatBudgetUSD, formatDate } from "@/lib/format";
import { MESSAGE_CHECK, PROSPECTING_DEADLINE, PROSPECTING_GOALS, QUALIFICATION_LABEL, countdownText, verifiedText } from "@/lib/prospecting";
import type { Account, ProspectingSummary } from "@/lib/types";

const COLD_LIST = "/prospectos?status=frio";

export function ResumenTab() {
  const { data, loading, error, reload, setData } = useApi("prospecting-summary", () => api.prospectingSummary());

  if (error && !data) return <ErrorState onRetry={reload} />;
  if (loading || !data) {
    return (
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
    );
  }

  const markVerified = (id: string) =>
    setData((s) => s && { ...s, stale_open_projects: s.stale_open_projects.filter((a) => a.id !== id) });

  return <Summary summary={data} onVerified={markVerified} />;
}

function Summary({ summary, onVerified }: { summary: ProspectingSummary; onVerified: (id: string) => void }) {
  const goals = summary.goals ?? PROSPECTING_GOALS;
  const deadline = summary.deadline || PROSPECTING_DEADLINE;
  const { totals } = summary;
  return (
    <div className="space-y-3">
      {/* Meta de la semana 4 */}
      <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <CalendarClock className="size-4 text-brand-text" aria-hidden /> Lista de {goals.ready_total} prospectos listos
            </CardTitle>
            <CardDescription>
              Fecha límite: {formatDate(deadline)} · <span className="font-semibold text-foreground">{countdownText(deadline)}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <p className="text-2xl font-semibold tabular-nums text-navy">
              {totals.ready} <span className="text-sm font-normal text-muted-foreground">de {goals.ready_total} listos para contactar</span>
            </p>
            <Meter value={totals.ready} max={goals.ready_total} label="Prospectos listos del equipo" />
            <p className="text-xs text-muted-foreground">{totals.cold} cuentas en frío en total.</p>
          </CardContent>
        </Card>
        <StatCard
          title="En frío sin responsable"
          value={totals.unassigned_cold}
          hint={totals.unassigned_cold > 0 ? "Asígnales responsable para que cuenten." : "Todas tienen responsable."}
          href={COLD_LIST}
        />
        <StatCard
          title="Con conflicto de interés"
          value={totals.conflicts}
          hint="No se contactan (cliente del empleador o competidor)."
        />
      </div>

      {/* Por integrante */}
      <section aria-labelledby="por-integrante">
        <h2 id="por-integrante" className="mb-2 text-sm font-semibold text-navy">
          Por integrante · meta {goals.ready_per_member} listos y {goals.weekly_new_contacts} contactos nuevos por semana
        </h2>
        {summary.members.length === 0 ? (
          <EmptyState title="Sin integrantes" />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {summary.members.map((m) => {
              const color = memberColor(m);
              return (
                <Card key={m.member_id} size="sm" aria-label={m.full_name} role="group">
                  <CardContent className="space-y-2.5">
                    <MemberAvatar member={m} size="sm" showName className="text-sm" />
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span>Listos</span>
                        <span className="font-medium tabular-nums">
                          {m.ready} / {goals.ready_per_member}
                        </span>
                      </div>
                      <Meter value={m.ready} max={goals.ready_per_member} color={color} label={`Listos de ${m.full_name}`} />
                      <p className="text-xs text-muted-foreground">{m.owned_cold} en frío a su nombre</p>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span>Contactados esta semana</span>
                        <span className="font-medium tabular-nums">
                          {m.contacted_week} / {goals.weekly_new_contacts}
                        </span>
                      </div>
                      <Meter
                        value={m.contacted_week}
                        max={goals.weekly_new_contacts}
                        color={color}
                        label={`Contactados esta semana por ${m.full_name}`}
                      />
                    </div>
                    <p className="flex justify-between text-xs">
                      <span>Agregados esta semana</span>
                      <span className="font-medium tabular-nums">{m.added_week}</span>
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid gap-3 lg:grid-cols-3">
        <MessageCheckCard check={summary.message_check} />
        <MissingCard missing={summary.missing} />
        <StaleProjectsCard projects={summary.stale_open_projects} onVerified={onVerified} />
      </div>
    </div>
  );
}

function StatCard({ title, value, hint, href }: { title: string; value: number; hint: string; href?: string }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        <p className="text-2xl font-semibold tabular-nums text-navy">{value}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
        {href && value > 0 && (
          <Link href={href} className="text-xs font-medium text-brand-text underline underline-offset-2">
            Ver cuentas en frío
          </Link>
        )}
      </CardContent>
    </Card>
  );
}

function MessageCheckCard({ check }: { check: ProspectingSummary["message_check"] }) {
  const size = check.window || MESSAGE_CHECK.window;
  const min = check.min_conversations || MESSAGE_CHECK.min_conversations;
  if (check.alert) {
    return (
      <Card size="sm" className="ring-destructive/40 bg-destructive/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5 text-destructive">
            <MessageSquareWarning className="size-4" aria-hidden /> Revisa el mensaje
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p role="status" className="text-sm font-medium text-destructive">
            {size} contactos dejaron {check.conversations} conversaci{check.conversations === 1 ? "ón" : "ones"}: cambia el mensaje o el tipo
            de cliente
          </p>
          <p className="text-xs text-muted-foreground">La meta es al menos {min} conversaciones por cada {size} contactos.</p>
          <Link href="/plantillas" className="text-xs font-medium text-brand-text underline underline-offset-2">
            Ir a plantillas
          </Link>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>¿Funciona el mensaje?</CardTitle>
        <CardDescription>Si {size} contactos dejan menos de {min} conversaciones, toca cambiar el mensaje o el tipo de cliente.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-1.5">
        <p className="text-sm">
          <span className="font-semibold tabular-nums">{Math.min(check.contacted, size)}</span> de {size} contactos medidos
        </p>
        <Meter value={Math.min(check.contacted, size)} max={size} color="#3D5A8A" label="Contactos medidos" />
        <p className="text-xs text-muted-foreground">
          {check.conversations} conversaci{check.conversations === 1 ? "ón" : "ones"} hasta ahora (mínimo {min}).
        </p>
      </CardContent>
    </Card>
  );
}

function MissingCard({ missing }: { missing: ProspectingSummary["missing"] }) {
  const pending = missing.filter((m) => m.count > 0);
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Qué falta</CardTitle>
        <CardDescription>Cuentas en frío (sin conflicto) que no cumplen cada chequeo.</CardDescription>
      </CardHeader>
      <CardContent>
        {pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nada pendiente: todas cumplen los seis chequeos.</p>
        ) : (
          <ul className="divide-y">
            {pending.map((m) => (
              <li key={m.key}>
                <Link
                  href={COLD_LIST}
                  className="flex items-center justify-between gap-2 py-1.5 text-sm hover:text-brand-text pointer-coarse:min-h-11"
                >
                  <span>{QUALIFICATION_LABEL[m.key] ?? m.key}</span>
                  <span className="tabular-nums font-medium">
                    {m.count} <span className="sr-only">cuentas sin cumplir</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function StaleProjectsCard({ projects, onVerified }: { projects: Account[]; onVerified: (id: string) => void }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Proyectos abiertos por verificar</CardTitle>
        <CardDescription>Sin verificar hace más de 3 días. Confirma que siguen abiertos antes de escribir.</CardDescription>
      </CardHeader>
      <CardContent>
        {projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todos los proyectos abiertos están verificados.</p>
        ) : (
          <ul className="divide-y">
            {projects.map((p) => (
              <StaleProject key={p.id} account={p} onVerified={onVerified} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function StaleProject({ account, onVerified }: { account: Account; onVerified: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const url = ensureUrl(account.platform_url);
  async function verify() {
    setBusy(true);
    const ok = await mutate(() => api.verifyAccount(account.id), `${account.name}: sigue abierto`);
    setBusy(false);
    if (ok) onVerified(account.id);
  }
  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <div className="min-w-0 flex-1">
        <Link href={`/prospectos/${account.id}`} className="block truncate text-sm font-medium hover:text-brand-text">
          {account.name}
        </Link>
        <p className="text-xs text-muted-foreground">
          {[account.platform, formatBudgetUSD(account.budget_min_usd, account.budget_max_usd), verifiedText(account.verified_at)]
            .filter((x) => x && x !== "—")
            .join(" · ")}
        </p>
      </div>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-brand-text underline underline-offset-2 pointer-coarse:min-h-11"
        >
          Abrir <ExternalLink className="size-3" aria-hidden />
          <span className="sr-only">{account.name} en la plataforma (pestaña nueva)</span>
        </a>
      )}
      <Button size="xs" variant="outline" onClick={verify} disabled={busy} aria-busy={busy || undefined} aria-label={`Sigue abierto: ${account.name}`}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCcw aria-hidden />} Sigue abierto
      </Button>
    </li>
  );
}
