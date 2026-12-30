"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { EmptyState } from "@/components/crm/states";
import { useMembers } from "@/hooks/use-catalogs";
import { formatCOP, formatHours, formatNumber, num } from "@/lib/format";
import { MIN_HOURLY_RATE_COP } from "@/lib/labels";
import type { ProjectDetail } from "@/lib/types";

function Line({ label, value, strong, hint }: { label: string; value: string; strong?: boolean; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-sm">
        {label}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <span className={`tabular-nums ${strong ? "text-base font-semibold text-navy" : "text-sm"}`}>{value}</span>
    </div>
  );
}

export function SplitTab({ project }: { project: ProjectDetail }) {
  const { members } = useMembers();
  const split = project.split;
  if (!split) return <EmptyState title="Sin reparto" description="Define el monto acordado para calcular el reparto." />;
  const commercial = members.find((m) => m.id === split.commercial_member_id) ?? project.sold_by ?? null;

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Bolsa del proyecto</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          <Line label="Monto acordado" value={formatCOP(project.amount_cop)} />
          <Line label="− Comisión de plataforma" value={formatCOP(project.platform_fee_cop)} />
          <Line label="Neto" value={formatCOP(split.net_cop)} strong />
          <Line label="Fondo común (10 %)" value={formatCOP(split.fund_cop)} />
          <Line label="Comercial (10 %)" value={formatCOP(split.commercial_cop)} hint={commercial ? `Para ${commercial.full_name}` : "Sin vendedor asignado"} />
          <Line label="Ejecución (80 %)" value={formatCOP(split.execution_cop)} hint={`Por horas · ${formatHours(split.total_hours)} registradas`} />
        </CardContent>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardTitle>Reparto por integrante</CardTitle>
        </CardHeader>
        <CardContent>
          {split.by_member.length === 0 ? (
            <EmptyState title="Aún no hay horas" description="El 80 % de ejecución se reparte según las horas registradas." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Integrante</TableHead>
                  <TableHead className="text-right">Horas</TableHead>
                  <TableHead className="text-right">Ejecución</TableHead>
                  <TableHead className="text-right">Comercial</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {split.by_member.map((r) => {
                  const m = members.find((x) => x.id === r.member_id);
                  return (
                    <TableRow key={r.member_id}>
                      <TableCell>
                        <MemberAvatar member={m ?? { code: r.code, color: "", full_name: r.full_name }} size="xs" showName />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatHours(r.hours)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatCOP(r.execution_cop)}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(r.commercial_cop) ? formatCOP(r.commercial_cop) : "—"}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{formatCOP(r.total_cop)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{formatHours(split.total_hours)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCOP(split.execution_cop)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCOP(split.commercial_cop)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCOP(split.by_member.reduce((a, r) => a + num(r.total_cop), 0))}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function QuoteTab({ project }: { project: ProjectDetail }) {
  const q = project.quote;
  if (!q) return <EmptyState title="Sin cotización" description="Define horas estimadas y tarifa en Resumen." />;
  const hours = num(q.estimated_hours);
  const rate = num(q.hourly_rate_cop);
  const contingency = num(q.contingency) || 1.2;
  const labor = hours * rate * contingency;
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Cotizador</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          <Line label="Horas estimadas" value={hours ? formatHours(hours) : "—"} />
          <Line
            label="Tarifa por hora"
            value={formatCOP(rate)}
            hint={rate < MIN_HOURLY_RATE_COP ? "Por debajo de la tarifa mínima (42.000 COP/h)" : "Tarifa mínima 42.000 COP/h"}
          />
          <Line label={`Contingencia ×${formatNumber(contingency)}`} value={formatCOP(labor)} hint="horas × tarifa × contingencia" />
          <Line label="+ Costos directos" value={formatCOP(q.direct_costs_cop)} />
          <Line label="Total" value={formatCOP(q.total_cop)} strong />
        </CardContent>
      </Card>
      <Card size="sm" className="ring-brand/40">
        <CardHeader>
          <CardTitle>Urgente (+30 %)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-2xl font-semibold tabular-nums text-brand-text">{formatCOP(q.urgent_total_cop)}</p>
          <p className="text-xs text-muted-foreground">Total × 1,3 para entregas con plazo urgente.</p>
          {num(project.amount_cop) > 0 && (
            <p className="text-xs">
              Monto acordado: <b>{formatCOP(project.amount_cop)}</b>{" "}
              <span className="text-muted-foreground">
                ({num(project.amount_cop) >= num(q.total_cop) ? "cubre" : "no cubre"} la cotización)
              </span>
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
