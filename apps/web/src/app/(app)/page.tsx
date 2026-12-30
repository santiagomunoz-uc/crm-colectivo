"use client";

import Link from "next/link";
import { AlarmClock, BriefcaseBusiness, Building2, CircleDollarSign, Star } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, PageHeader } from "@/components/crm/states";
import { FollowupBadge, LeadStatusBadge } from "@/components/crm/status-badge";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { Meter } from "@/components/crm/meter";
import { useApi } from "@/hooks/use-api";
import { memberColor, useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { formatCOP, formatHours, formatShortDate, followupState, num } from "@/lib/format";
import { FUNNEL_GOALS, PROJECT_STATUS_COLOR, PROJECT_STATUS_LABEL } from "@/lib/labels";
import { PROJECT_STATUSES, type Account } from "@/lib/types";

function Kpi({ icon: Icon, label, value, loading }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode; loading: boolean }) {
  return (
    <Card size="sm">
      <CardContent className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-md bg-navy/5 text-navy">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          {loading ? <Skeleton className="mt-1 h-6 w-20" /> : <p className="text-lg font-semibold break-words tabular-nums text-navy sm:text-xl">{value}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

function AccountLine({ account, showFollowup }: { account: Account; showFollowup?: boolean }) {
  const { members } = useMembers();
  const owner = account.owner ?? members.find((m) => m.id === account.owner_id) ?? null;
  return (
    <li>
      <Link
        href={`/prospectos/${account.id}`}
        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
      >
        {account.priority != null && !showFollowup && (
          <span className="flex size-5 shrink-0 items-center justify-center rounded bg-brand/10 text-xs font-semibold text-brand-text">
            {account.priority}
          </span>
        )}
        <MemberAvatar member={owner} size="xs" />
        <span className="min-w-0 flex-1 truncate font-medium">{account.name}</span>
        <LeadStatusBadge status={account.status} className="hidden sm:inline-flex" />
        {showFollowup && (
          <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            {formatShortDate(account.next_followup_at)}
            <FollowupBadge state={followupState(account.next_followup_at)} />
          </span>
        )}
      </Link>
    </li>
  );
}

export default function DashboardPage() {
  const { data, loading, error, reload } = useApi("dashboard", api.dashboard);
  const { members } = useMembers();

  if (error && !data) {
    return (
      <>
        <PageHeader title="Tablero" />
        <ErrorState onRetry={reload} />
      </>
    );
  }

  const funnel = data?.funnel_month;
  const goals = funnel?.goals ?? FUNNEL_GOALS;
  const funnelRows = [
    { key: "contacted", label: "Contactos", value: funnel?.contacted ?? 0, goal: goals.contacted, color: "#3D5A8A" },
    { key: "diagnostics", label: "Diagnósticos", value: funnel?.diagnostics ?? 0, goal: goals.diagnostics, color: "#2A7F86" },
    { key: "quotes", label: "Cotizaciones", value: funnel?.quotes ?? 0, goal: goals.quotes, color: "#B4531F" },
    { key: "won", label: "Ventas", value: funnel?.won ?? 0, goal: goals.won, color: "#4E8A3A" },
  ];
  const byStatus = new Map((data?.projects_by_status ?? []).map((p) => [p.status, p.count]));
  const maxProjects = Math.max(1, ...Array.from(byStatus.values()));
  const hours = data?.hours_month_by_member ?? [];
  const maxHours = Math.max(1, ...hours.map((h) => num(h.hours)));
  const month = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric" }).format(new Date());

  return (
    <>
      <PageHeader title="Tablero" description={`Resumen de ${month}`} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi icon={Building2} label="Cuentas" value={data?.totals.accounts ?? 0} loading={loading} />
        <Kpi icon={BriefcaseBusiness} label="Proyectos abiertos" value={data?.totals.open_projects ?? 0} loading={loading} />
        <Kpi icon={CircleDollarSign} label="Ingresos (proyectos no cancelados)" value={formatCOP(data?.totals.revenue_cop ?? 0)} loading={loading} />
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card size="sm">
          <CardHeader>
            <CardTitle>Embudo del mes vs. meta</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {funnelRows.map((r) => (
              <div key={r.key}>
                <div className="mb-1 flex items-baseline justify-between text-xs">
                  <span className="font-medium">{r.label}</span>
                  {loading ? (
                    <Skeleton className="h-3 w-10" />
                  ) : (
                    <span className="tabular-nums text-muted-foreground">
                      <span className="font-semibold text-foreground">{r.value}</span> / {r.goal}
                    </span>
                  )}
                </div>
                <Meter value={r.value} max={r.goal} color={r.color} label={r.label} className="h-2" />
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Meta mensual: 50 contactos → 10 diagnósticos → 3 cotizaciones → 1 venta.</p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <AlarmClock className="size-4 text-brand-text" aria-hidden /> Seguimientos para hoy
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-7" />)}</div>
            ) : (data?.followups_due ?? []).length === 0 ? (
              <EmptyState title="Nada pendiente hoy" description="No hay cuentas con seguimiento vencido o para hoy." />
            ) : (
              <ul className="-mx-2 max-h-80 overflow-y-auto">
                {data!.followups_due.map((a) => <AccountLine key={a.id} account={a} showFollowup />)}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Star className="size-4 text-brand-text" aria-hidden /> Empezar por estos diez
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-7" />)}</div>
            ) : (data?.top_priority ?? []).length === 0 ? (
              <EmptyState title="Sin prioridades" description="Asigna prioridad 1–10 a las cuentas para verlas aquí." />
            ) : (
              <ul className="-mx-2 max-h-80 overflow-y-auto">
                {data!.top_priority.map((a) => <AccountLine key={a.id} account={a} />)}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card size="sm">
          <CardHeader>
            <CardTitle>Proyectos por estado</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {loading
              ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-5" />)
              : PROJECT_STATUSES.map((s) => {
                  const count = byStatus.get(s) ?? 0;
                  return (
                    <Link
                      key={s}
                      href={`/proyectos?status=${s}`}
                      aria-label={`${PROJECT_STATUS_LABEL[s]}: ${count} proyecto${count === 1 ? "" : "s"}`}
                      className="grid grid-cols-[9rem_1fr_2rem] items-center gap-2 rounded-sm text-xs hover:bg-muted"
                    >
                      <span className="truncate">{PROJECT_STATUS_LABEL[s]}</span>
                      <Meter value={count} max={maxProjects} color={PROJECT_STATUS_COLOR[s]} label={`Proyectos en ${PROJECT_STATUS_LABEL[s]}`} className="h-2" />
                      <span className="text-right font-semibold tabular-nums">{count}</span>
                    </Link>
                  );
                })}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle>Horas de este mes por integrante</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-6" />)
            ) : hours.length === 0 ? (
              <EmptyState title="Sin horas registradas este mes" />
            ) : (
              hours.map((h) => {
                const m = members.find((x) => x.id === h.member_id);
                const color = memberColor(m ?? { code: h.code, color: "" });
                return (
                  <div key={h.member_id} className="grid grid-cols-[1.5rem_8rem_1fr_3.5rem] items-center gap-2 text-xs">
                    <MemberAvatar member={m ?? { code: h.code, color, full_name: h.full_name }} size="xs" />
                    <span className="truncate">{h.full_name}</span>
                    <Meter value={num(h.hours)} max={maxHours} color={color} label={`Horas de ${h.full_name} este mes`} className="h-2" />
                    <span className="text-right font-semibold tabular-nums">{formatHours(h.hours)}</span>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
