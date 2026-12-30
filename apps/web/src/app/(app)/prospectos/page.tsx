"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccountCreateDialog } from "@/components/crm/account-create-dialog";
import { SelectField, toOptions } from "@/components/crm/field";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { ReadyBadge } from "@/components/crm/qualification";
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from "@/components/crm/states";
import { FollowupBadge, LeadStatusBadge } from "@/components/crm/status-badge";
import { MoveMenu } from "@/components/crm/status-menu";
import { ViewToggle, type ViewMode } from "@/components/crm/view-toggle";
import { mutate, useApi } from "@/hooks/use-api";
import { useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { formatBudgetUSD, formatShortDate, followupState } from "@/lib/format";
import { qualificationOf } from "@/lib/prospecting";
import { ACCOUNT_KIND_LABEL, LEAD_STATUS_COLOR, LEAD_STATUS_LABEL, REGIONS } from "@/lib/labels";
import { LEAD_STATUSES, type Account, type AccountKind, type LeadStatus } from "@/lib/types";
import { useUrlState } from "../url-state";
import { EMPTY, parseProspectosParams, serializeProspectosParams, type Filters } from "./params";

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function NextFollowup({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {formatShortDate(value)} <FollowupBadge state={followupState(value)} />
    </span>
  );
}

export default function ProspectosPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={10} />}>
      <Prospectos />
    </Suspense>
  );
}

function Prospectos() {
  const { members } = useMembers();
  const [state, setState] = useUrlState(parseProspectosParams, serializeProspectosParams, 300);
  const { view: chosenView, ...filters } = state;
  const view: ViewMode = chosenView ?? "tabla";
  const setView = (v: ViewMode) => setState((st) => ({ ...st, view: v }));
  const setFilters = (f: Filters) => setState((st) => ({ ...f, view: st.view }));
  const q = useDebounced(filters.q);
  const [moving, setMoving] = useState<string | null>(null);
  const [focusCard, setFocusCard] = useState<{ id: string; status: string } | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());

  const query = useMemo(
    () => ({
      status: (filters.status || undefined) as LeadStatus | undefined,
      owner_id: filters.owner_id || undefined,
      kind: (filters.kind || undefined) as AccountKind | undefined,
      region: filters.region || undefined,
      q: q.trim() || undefined,
      priority_only: filters.priority_only || undefined,
      due: filters.due || undefined,
    }),
    [filters.status, filters.owner_id, filters.kind, filters.region, q, filters.priority_only, filters.due],
  );
  const key = JSON.stringify(query);
  const { data, loading, error, reload, setData } = useApi(`accounts:${key}`, () => api.accounts(query));
  const accounts = data ?? [];

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setState((st) => ({ ...st, [k]: v }));
  const hasFilters = (Object.keys(EMPTY) as (keyof Filters)[]).some((k) => filters[k] !== EMPTY[k]);

  async function move(account: Account, status: LeadStatus) {
    if (moving) return; // un cambio a la vez
    setMoving(account.id);
    const updated = await mutate(
      () => api.changeAccountStatus(account.id, { status }),
      `${account.name} → ${LEAD_STATUS_LABEL[status]}`,
    );
    setMoving(null);
    if (updated) {
      setData((list) => list?.map((a) => (a.id === account.id ? { ...a, ...updated, owner: updated.owner ?? a.owner } : a)));
    }
    setFocusCard({ id: account.id, status: updated ? status : account.status });
  }

  // Tras mover una tarjeta, el foco vuelve a su botón "Mover a…" en la nueva columna.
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

  const ownerOf = (a: Account) => a.owner ?? members.find((m) => m.id === a.owner_id) ?? null;

  return (
    <>
      <PageHeader
        title="Prospectos"
        description={loading ? "Cargando…" : `${accounts.length} cuenta${accounts.length === 1 ? "" : "s"}`}
        actions={
          <>
            <ViewToggle value={view} onChange={setView} />
            <AccountCreateDialog onCreated={reload} />
          </>
        }
      />

      {/* Filtros */}
      <div className="mb-3 grid grid-cols-2 gap-2 rounded-lg border bg-card p-2 sm:grid-cols-3 lg:grid-cols-[minmax(12rem,1.5fr)_repeat(4,minmax(8rem,1fr))_auto]">
        <div className="relative col-span-2 sm:col-span-3 lg:col-span-1">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar nombre, ciudad, sector, oferta…"
            className="pl-7"
            value={filters.q}
            onChange={(e) => set("q", e.target.value)}
            aria-label="Buscar"
          />
        </div>
        <SelectField aria-label="Estado" value={filters.status} onChange={(v) => set("status", v)} placeholder="Todos los estados" options={toOptions(LEAD_STATUS_LABEL, LEAD_STATUSES)} />
        <SelectField
          aria-label="Responsable"
          value={filters.owner_id}
          onChange={(v) => set("owner_id", v)}
          placeholder="Todo el equipo"
          options={members.map((m) => ({ value: m.id, label: `${m.code} · ${m.full_name}` }))}
        />
        <SelectField aria-label="Tipo" value={filters.kind} onChange={(v) => set("kind", v)} placeholder="Empresas y proyectos" options={toOptions(ACCOUNT_KIND_LABEL)} />
        <SelectField aria-label="Región" value={filters.region} onChange={(v) => set("region", v)} placeholder="Todas las regiones" options={REGIONS.map((r) => ({ value: r, label: r }))} />
        <div className="col-span-2 flex flex-wrap items-center gap-3 sm:col-span-3 lg:col-span-1">
          <Label className="flex items-center gap-1.5 text-xs font-normal whitespace-nowrap">
            <Checkbox checked={filters.priority_only} onCheckedChange={(c) => set("priority_only", c === true)} />
            Solo prioridad
          </Label>
          <Label className="flex items-center gap-1.5 text-xs font-normal whitespace-nowrap">
            <Checkbox checked={filters.due} onCheckedChange={(c) => set("due", c === true)} />
            Solo vencidos
          </Label>
          {hasFilters && (
            <Button size="xs" variant="ghost" onClick={() => setFilters(EMPTY)}>
              <X /> Limpiar
            </Button>
          )}
        </div>
      </div>

      {error && !data ? (
        <ErrorState onRetry={reload} />
      ) : loading && !data ? (
        <ListSkeleton rows={10} />
      ) : accounts.length === 0 ? (
        <EmptyState
          title={hasFilters ? "Ninguna cuenta coincide con los filtros" : "Todavía no hay cuentas"}
          description={hasFilters ? "Prueba quitando algún filtro." : "Crea la primera con “Nueva cuenta”."}
        />
      ) : view === "tabla" ? (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="bg-navy hover:bg-navy">
                <TableHead className="w-10 text-white">#</TableHead>
                <TableHead className="text-white">Cuenta</TableHead>
                <TableHead className="text-white">Estado</TableHead>
                <TableHead className="text-white">Listo</TableHead>
                <TableHead className="hidden text-white md:table-cell">Responsable</TableHead>
                <TableHead className="hidden text-white lg:table-cell">Ubicación</TableHead>
                <TableHead className="hidden text-white xl:table-cell">Sector / presupuesto</TableHead>
                <TableHead className="text-white">Seguimiento</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">{a.priority ?? ""}</TableCell>
                  <TableCell className="max-w-[16rem]">
                    <Link href={`/prospectos/${a.id}`} className="block truncate font-medium hover:text-brand-text">
                      {a.name}
                    </Link>
                    <span className="text-xs text-muted-foreground">{ACCOUNT_KIND_LABEL[a.kind]}</span>
                  </TableCell>
                  <TableCell>
                    <LeadStatusBadge status={a.status} />
                  </TableCell>
                  <TableCell>
                    <ReadyBadge qualification={qualificationOf(a)} compact />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <MemberAvatar member={ownerOf(a)} size="xs" showName />
                  </TableCell>
                  <TableCell className="hidden max-w-[12rem] truncate text-xs lg:table-cell">
                    {[a.city, a.country].filter(Boolean).join(", ") || a.region || "—"}
                  </TableCell>
                  <TableCell className="hidden max-w-[16rem] truncate text-xs xl:table-cell">
                    {a.kind === "proyecto_abierto" ? formatBudgetUSD(a.budget_min_usd, a.budget_max_usd) : a.sector ?? "—"}
                  </TableCell>
                  <TableCell className="text-xs">
                    <NextFollowup value={a.next_followup_at} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div ref={board} className="-mx-3 snap-x snap-mandatory scroll-px-3 overflow-x-auto px-3 pb-2 sm:mx-0 sm:px-0">
          <div className="flex items-start gap-3 md:items-stretch">
            {LEAD_STATUSES.map((status) => {
              const items = accounts.filter((a) => a.status === status);
              return (
                <section
                  key={status}
                  data-status={status}
                  tabIndex={-1}
                  aria-label={`${LEAD_STATUS_LABEL[status]}: ${items.length} cuenta${items.length === 1 ? "" : "s"}`}
                  className="flex w-[min(16rem,85vw)] shrink-0 snap-start flex-col rounded-lg bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <header className="flex items-center justify-between gap-2 border-b px-2.5 py-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <span className="size-2 rounded-full" style={{ backgroundColor: LEAD_STATUS_COLOR[status] }} />
                      {LEAD_STATUS_LABEL[status]}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">{items.length}</span>
                  </header>
                  <div className="flex min-h-16 flex-col gap-2 p-2 md:max-h-[70dvh] md:overflow-y-auto">
                    {items.map((a) => (
                      <article key={a.id} data-card-id={a.id} aria-busy={moving === a.id || undefined} className="rounded-md border bg-card p-2 shadow-xs aria-busy:opacity-60">
                        <div className="flex items-start gap-1">
                          <Link href={`/prospectos/${a.id}`} className="min-w-0 flex-1 text-sm leading-snug font-medium hover:text-brand-text">
                            {a.priority != null && (
                              <span className="mr-1 rounded bg-brand/10 px-1 text-xs font-semibold text-brand-text">#{a.priority}</span>
                            )}
                            {a.name}
                          </Link>
                          <MoveMenu
                            current={a.status}
                            statuses={LEAD_STATUSES}
                            labels={LEAD_STATUS_LABEL}
                            colors={LEAD_STATUS_COLOR}
                            onMove={(s) => move(a, s)}
                            itemName={a.name}
                            ref={(el) => {
                              if (el) triggers.current.set(a.id, el);
                              else triggers.current.delete(a.id);
                            }}
                          />
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {a.kind === "proyecto_abierto"
                            ? `${a.platform ?? "Proyecto abierto"} · ${formatBudgetUSD(a.budget_min_usd, a.budget_max_usd)}`
                            : [a.city, a.sector].filter(Boolean).join(" · ") || "—"}
                        </p>
                        <div className="mt-1.5 flex items-center justify-between text-xs">
                          <MemberAvatar member={ownerOf(a)} size="xs" />
                          {a.next_followup_at && <NextFollowup value={a.next_followup_at} />}
                        </div>
                      </article>
                    ))}
                    {items.length === 0 && <p className="py-3 text-center text-xs text-muted-foreground">Sin cuentas</p>}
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
