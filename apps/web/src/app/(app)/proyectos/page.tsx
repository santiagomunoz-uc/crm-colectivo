"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { CalendarDays, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SelectField } from "@/components/crm/field";
import { LineChips } from "@/components/crm/line-chips";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { Meter } from "@/components/crm/meter";
import { ProjectCreateDialog } from "@/components/crm/project-create-dialog";
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from "@/components/crm/states";
import { ProjectStatusBadge } from "@/components/crm/status-badge";
import { MoveMenu } from "@/components/crm/status-menu";
import { ViewToggle, type ViewMode } from "@/components/crm/view-toggle";
import { mutate, useApi } from "@/hooks/use-api";
import { useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { formatCOP, formatShortDate, isPastDate } from "@/lib/format";
import { PACKAGE_LABEL, PROJECT_STATUS_COLOR, PROJECT_STATUS_LABEL } from "@/lib/labels";
import { PROJECT_STATUSES, type ProjectListItem, type ProjectStatus } from "@/lib/types";
import { useIsMobile, useUrlState } from "../url-state";
import { parseProyectosParams, serializeProyectosParams } from "./params";

function Progress({ p }: { p: ProjectListItem["progress"] }) {
  const done = p?.done ?? 0;
  const total = p?.total ?? 0;
  return (
    <div className="flex items-center gap-2">
      <Meter value={done} max={Math.max(total, 1)} color="#B4531F" className="flex-1" label={`Tareas hechas: ${done} de ${total}`} />
      <span className="text-xs tabular-nums text-muted-foreground">
        {done}/{total}
      </span>
    </div>
  );
}

function Due({ date, status }: { date: string | null; status: ProjectStatus }) {
  if (!date) return <span className="text-muted-foreground">—</span>;
  const late = isPastDate(date) && !["entregado", "soporte", "cerrado", "cancelado"].includes(status);
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${late ? "font-semibold text-red-700" : ""}`}>
      {late ? <TriangleAlert className="size-3" aria-hidden /> : <CalendarDays className="size-3" aria-hidden />} {formatShortDate(date)}
      {late && <span>· vencida</span>}
    </span>
  );
}

export default function ProyectosPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={8} />}>
      <Proyectos />
    </Suspense>
  );
}

function Proyectos() {
  const { members } = useMembers();
  const [state, setState] = useUrlState(parseProyectosParams, serializeProyectosParams);
  const isMobile = useIsMobile();
  const view: ViewMode = state.view ?? (isMobile ? "tabla" : "kanban");
  const leadId = state.lead_id;
  const setView = (v: ViewMode) => setState((st) => ({ ...st, view: v }));
  const setLeadId = (v: string) => setState((st) => ({ ...st, lead_id: v }));
  const clearStatus = () => setState((st) => ({ ...st, status: "" }));
  const [moving, setMoving] = useState<string | null>(null);
  const [focusCard, setFocusCard] = useState<{ id: string; status: string } | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const { data, loading, error, reload, setData } = useApi(`projects:${leadId}`, () =>
    api.projects({ lead_id: leadId || undefined }),
  );
  const all = data ?? [];
  const projects = state.status ? all.filter((p) => p.status === state.status) : all;
  const columns = state.status ? [state.status] : PROJECT_STATUSES;

  async function move(p: ProjectListItem, status: ProjectStatus) {
    if (moving) return; // un cambio a la vez
    setMoving(p.id);
    const updated = await mutate(() => api.changeProjectStatus(p.id, { status }), `${p.name} → ${PROJECT_STATUS_LABEL[status]}`);
    setMoving(null);
    if (updated) {
      setData((list) =>
        list?.map((x) => (x.id === p.id ? { ...x, ...updated, account: updated.account ?? x.account, lead: updated.lead ?? x.lead, progress: x.progress } : x)),
      );
    }
    setFocusCard({ id: p.id, status: updated ? status : p.status });
  }

  // Tras mover una tarjeta, el foco vuelve a su botón "Mover a…" (o a la columna si quedó oculta por el filtro).
  useEffect(() => {
    if (!focusCard) return;
    const t = setTimeout(() => {
      const trigger = triggers.current.get(focusCard.id);
      const target =
        trigger ??
        board.current?.querySelector<HTMLElement>(`section[data-status="${focusCard.status}"]`) ??
        board.current?.querySelector<HTMLElement>("section");
      target?.focus();
      setFocusCard(null);
    }, 0);
    return () => clearTimeout(t);
  }, [focusCard, data]);

  const leadOf = (p: ProjectListItem) => p.lead ?? members.find((m) => m.id === p.lead_id) ?? null;

  return (
    <>
      <PageHeader
        title="Proyectos"
        description={loading ? "Cargando…" : `${projects.length} proyecto${projects.length === 1 ? "" : "s"}`}
        actions={
          <>
            <SelectField
              aria-label="Responsable"
              className="w-48"
              value={leadId}
              onChange={setLeadId}
              placeholder="Todo el equipo"
              options={members.map((m) => ({ value: m.id, label: `${m.code} · ${m.full_name}` }))}
            />
            <ViewToggle value={view} onChange={setView} />
            <ProjectCreateDialog />
          </>
        }
      />

      {state.status && (
        <div className="mb-3 flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2 py-1">
            <span className="size-2 rounded-full" style={{ backgroundColor: PROJECT_STATUS_COLOR[state.status] }} aria-hidden />
            Estado: <b className="font-semibold">{PROJECT_STATUS_LABEL[state.status]}</b>
          </span>
          <Button size="xs" variant="ghost" onClick={clearStatus}>
            <X /> Ver todos los estados
          </Button>
        </div>
      )}

      {error && !data ? (
        <ErrorState onRetry={reload} />
      ) : loading && !data ? (
        <ListSkeleton rows={8} />
      ) : projects.length === 0 ? (
        <EmptyState
          title={state.status ? `Sin proyectos en “${PROJECT_STATUS_LABEL[state.status]}”` : "Sin proyectos"}
          description={state.status ? "Prueba con otro estado o quita el filtro." : "Crea uno nuevo o convierte un prospecto ganado desde su ficha."}
        />
      ) : view === "tabla" ? (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="bg-navy hover:bg-navy">
                <TableHead className="text-white">Proyecto</TableHead>
                <TableHead className="text-white">Estado</TableHead>
                <TableHead className="hidden text-white md:table-cell">Responsable</TableHead>
                <TableHead className="hidden text-white lg:table-cell">Líneas</TableHead>
                <TableHead className="hidden w-36 text-white sm:table-cell">Tareas</TableHead>
                <TableHead className="hidden text-right text-white md:table-cell">Monto</TableHead>
                <TableHead className="text-white">Entrega</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="max-w-[18rem]">
                    <Link href={`/proyectos/${p.id}`} className="block truncate font-medium hover:text-brand-text">
                      {p.name}
                    </Link>
                    <span className="block truncate text-xs text-muted-foreground">
                      {p.account?.name ?? "Sin cuenta"} · {PACKAGE_LABEL[p.package]}
                    </span>
                  </TableCell>
                  <TableCell>
                    <ProjectStatusBadge status={p.status} />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <MemberAvatar member={leadOf(p)} size="xs" showName />
                  </TableCell>
                  <TableCell className="hidden max-w-[16rem] lg:table-cell">
                    <LineChips ids={p.service_line_ids} />
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Progress p={p.progress} />
                  </TableCell>
                  <TableCell className="hidden text-right text-xs tabular-nums md:table-cell">{formatCOP(p.amount_cop)}</TableCell>
                  <TableCell className="text-xs">
                    <Due date={p.due_date} status={p.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div ref={board} className="-mx-3 snap-x snap-mandatory scroll-px-3 overflow-x-auto px-3 pb-2 sm:mx-0 sm:px-0">
          <div className="flex items-start gap-3 md:items-stretch">
            {columns.map((status) => {
              const items = projects.filter((p) => p.status === status);
              return (
                <section
                  key={status}
                  data-status={status}
                  tabIndex={-1}
                  aria-label={`${PROJECT_STATUS_LABEL[status]}: ${items.length} proyecto${items.length === 1 ? "" : "s"}`}
                  className="flex w-[min(16rem,85vw)] shrink-0 snap-start flex-col rounded-lg bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <header className="flex items-center justify-between gap-2 border-b px-2.5 py-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <span className="size-2 rounded-full" style={{ backgroundColor: PROJECT_STATUS_COLOR[status] }} />
                      {PROJECT_STATUS_LABEL[status]}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">{items.length}</span>
                  </header>
                  <div className="flex min-h-16 flex-col gap-2 p-2 md:max-h-[72dvh] md:overflow-y-auto">
                    {items.map((p) => (
                      <article key={p.id} data-card-id={p.id} aria-busy={moving === p.id || undefined} className="rounded-md border bg-card p-2 shadow-xs aria-busy:opacity-60">
                        <div className="flex items-start gap-1">
                          <div className="min-w-0 flex-1">
                            <Link href={`/proyectos/${p.id}`} className="block text-sm leading-snug font-medium hover:text-brand-text">
                              {p.name}
                            </Link>
                            <p className="truncate text-xs text-muted-foreground">{p.account?.name ?? "Sin cuenta"}</p>
                          </div>
                          <MoveMenu
                            current={p.status}
                            statuses={PROJECT_STATUSES}
                            labels={PROJECT_STATUS_LABEL}
                            colors={PROJECT_STATUS_COLOR}
                            onMove={(s) => move(p, s)}
                            itemName={p.name}
                            ref={(el) => {
                              if (el) triggers.current.set(p.id, el);
                              else triggers.current.delete(p.id);
                            }}
                          />
                        </div>
                        <div className="mt-2">
                          <Progress p={p.progress} />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-xs">
                          <MemberAvatar member={leadOf(p)} size="xs" />
                          <Due date={p.due_date} status={p.status} />
                        </div>
                      </article>
                    ))}
                    {items.length === 0 && <p className="py-3 text-center text-xs text-muted-foreground">Sin proyectos</p>}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
