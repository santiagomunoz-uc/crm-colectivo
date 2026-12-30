"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { EmptyState, ErrorState, PageHeader } from "@/components/crm/states";
import { LeadStatusBadge, ProjectStatusBadge } from "@/components/crm/status-badge";
import { useApi } from "@/hooks/use-api";
import { memberColor, useMembers, useServiceLines } from "@/hooks/use-catalogs";

const MEMBER_LINE: Record<string, number> = { JP: 5, SM: 2, SO: 3, MO: 4 };
import { api } from "@/lib/api";
import { formatHours, num } from "@/lib/format";
import { OPEN_PROJECT_STATUSES } from "@/lib/labels";
import { LEAD_STATUSES } from "@/lib/types";

export default function EquipoPage() {
  const { members, loading: loadingMembers } = useMembers();
  const { lines } = useServiceLines();
  const accounts = useApi("equipo:accounts", () => api.accounts());
  const projects = useApi("equipo:projects", () => api.projects());
  const dashboard = useApi("equipo:dashboard", api.dashboard);

  const loading = loadingMembers || accounts.loading || projects.loading || dashboard.loading;
  const failed = (accounts.error && !accounts.data) || (projects.error && !projects.data);

  if (failed) {
    return (
      <>
        <PageHeader title="Equipo" />
        <ErrorState
          onRetry={() => {
            void accounts.reload();
            void projects.reload();
            void dashboard.reload();
          }}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Equipo" description="Cuentas, proyectos abiertos y horas del mes por integrante" />
      {loading && members.length === 0 ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-64" />
          ))}
        </div>
      ) : members.length === 0 ? (
        <EmptyState title="Sin integrantes" description="Carga supabase/seed.sql para crear a los 4 integrantes." />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {members.map((m) => {
            const color = memberColor(m);
            const owned = (accounts.data ?? []).filter((a) => a.owner_id === m.id);
            const byStatus = LEAD_STATUSES.map((s) => ({ s, n: owned.filter((a) => a.status === s).length })).filter((x) => x.n > 0);
            const led = (projects.data ?? []).filter((p) => p.lead_id === m.id && OPEN_PROJECT_STATUSES.includes(p.status));
            const hours = dashboard.data?.hours_month_by_member.find((h) => h.member_id === m.id)?.hours ?? 0;
            // Línea que lidera cada integrante (plan interno, diap. 4 y 7)
            const lineId = MEMBER_LINE[m.code];
            const line = lineId ? lines.find((l) => l.id === lineId) : undefined;
            return (
              <Card key={m.id} size="sm" className="border-t-4" style={{ borderTopColor: color }}>
                <CardHeader>
                  <div className="flex items-center gap-3">
                    <MemberAvatar member={m} size="md" />
                    <div className="min-w-0">
                      <CardTitle className="truncate">{m.full_name}</CardTitle>
                      <p className="truncate text-xs text-muted-foreground">{m.role}</p>
                      {line && (
                        <span className="mt-0.5 inline-flex items-center gap-1 rounded px-1.5 text-xs font-medium text-navy" style={{ backgroundColor: `${line.color}1F` }}>
                          <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: line.color }} aria-hidden />
                          <span>{line.name}</span>
                        </span>
                      )}
                    </div>
                    <div className="ml-auto text-right">
                      <p className="text-lg font-semibold tabular-nums text-navy">
                        {formatHours(num(hours))}
                      </p>
                      <p className="text-xs text-muted-foreground">este mes</p>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div>
                    <p className="mb-1 text-xs font-medium">Cuentas a cargo ({owned.length})</p>
                    {byStatus.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Sin cuentas asignadas</p>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {byStatus.map(({ s, n }) => (
                          <span key={s} className="inline-flex items-center gap-1">
                            <LeadStatusBadge status={s} />
                            <span className="text-xs font-semibold tabular-nums">{n}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-medium">Proyectos abiertos que lidera ({led.length})</p>
                    {led.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Ninguno</p>
                    ) : (
                      <ul className="divide-y">
                        {led.map((p) => (
                          <li key={p.id}>
                            <Link href={`/proyectos/${p.id}`} className="flex items-center gap-2 py-1.5 text-sm hover:text-brand-text">
                              <span className="min-w-0 flex-1 truncate">{p.name}</span>
                              <ProjectStatusBadge status={p.status} />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
