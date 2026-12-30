"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Ban, CalendarClock, Loader2, Save, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AccountFields, accountToForm, formToAccountInput, type AccountFormState } from "@/components/crm/account-fields";
import { ConfirmDialog } from "@/components/crm/confirm-button";
import { SelectField, toOptions } from "@/components/crm/field";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { ErrorState } from "@/components/crm/states";
import { FollowupBadge, LeadStatusBadge, ProjectStatusBadge } from "@/components/crm/status-badge";
import { mutate, useApi } from "@/hooks/use-api";
import { useCurrentMember, useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { formatBudgetUSD, formatCOP, formatDate, formatDateTime, followupState } from "@/lib/format";
import { ACCOUNT_KIND_LABEL, LEAD_STATUS_LABEL } from "@/lib/labels";
import { LEAD_STATUSES, type AccountDetail, type LeadStatus } from "@/lib/types";
import { ActivityCard } from "./activity-card";
import { ContactsCard } from "./contacts-card";
import { ConvertDialog } from "./convert-dialog";
import { MessagePanel } from "./message-panel";
import { QualificationCard } from "./qualification-card";
import { BackLink as HistoryBackLink } from "../../url-state";

function StatusPanel({ account, onChanged }: { account: AccountDetail; onChanged: () => void }) {
  const { member: me } = useCurrentMember();
  const [status, setStatus] = useState<LeadStatus>(account.status);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setStatus(account.status), [account.status]);

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    if (status === account.status) return;
    setBusy(true);
    const ok = await mutate(
      () => api.changeAccountStatus(account.id, { status, note: note.trim() || undefined, member_id: me?.id }),
      `Estado: ${LEAD_STATUS_LABEL[status]}`,
    );
    setBusy(false);
    if (ok) {
      setNote("");
      onChanged();
    }
  }

  const fu = followupState(account.next_followup_at);

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Estado y seguimiento</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <LeadStatusBadge status={account.status} />
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarClock className="size-3.5" />
            Próximo seguimiento:{" "}
            <span className={fu === "vencido" ? "inline-flex items-center gap-0.5 font-semibold text-red-700" : "font-medium text-foreground"}>
              {fu === "vencido" && <TriangleAlert className="size-3" aria-hidden />}
              {account.next_followup_at ? formatDate(account.next_followup_at) : "sin fecha"}
            </span>
            <FollowupBadge state={fu} />
          </span>
        </div>
        <p className="text-xs text-muted-foreground">Último contacto: {formatDateTime(account.last_contact_at)}</p>
        <form onSubmit={apply} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(10rem,14rem)_1fr_auto]">
          <SelectField aria-label="Nuevo estado" value={status} onChange={(v) => setStatus(v as LeadStatus)} options={toOptions(LEAD_STATUS_LABEL, LEAD_STATUSES)} />
          <Input placeholder="Nota (opcional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Nota del cambio" />
          <Button type="submit" disabled={busy || status === account.status} aria-busy={busy}>
            {busy && <Loader2 className="animate-spin" aria-hidden />} Cambiar estado
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          Contactado → seguimiento en 3 días · Seguimiento 1 → 4 días más · Respondió/Diagnóstico/Cotización → 2 días.
        </p>
      </CardContent>
    </Card>
  );
}

function DataCard({ account, onSaved }: { account: AccountDetail; onSaved: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState<AccountFormState>(() => accountToForm(account));
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setForm(accountToForm(account)), [account]);
  const dirty = JSON.stringify(form) !== JSON.stringify(accountToForm(account));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setBusy(true);
    const ok = await mutate(() => api.updateAccount(account.id, formToAccountInput(form)), "Datos guardados");
    setBusy(false);
    if (ok) onSaved();
  }

  return (
    <Card size="sm">
      <form onSubmit={save} className="contents">
        <CardHeader>
          <CardTitle>Datos</CardTitle>
          <CardAction>
            <Button type="submit" size="xs" disabled={!dirty || busy} aria-busy={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Save />} Guardar
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <AccountFields value={form} onChange={setForm} idPrefix="edit-acc" />
          {dirty && (
            <div className="sticky bottom-2 mt-3 flex justify-end gap-2 rounded-lg border bg-card p-2 shadow-sm">
              <Button type="button" size="sm" variant="outline" onClick={() => setForm(accountToForm(account))}>
                Descartar
              </Button>
              <Button type="submit" size="sm" disabled={busy} aria-busy={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden />} Guardar cambios
              </Button>
            </div>
          )}
          {/* Zona de peligro: lejos de "Guardar" para no borrar por error */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <p className="text-xs text-muted-foreground">Elimina la cuenta con sus contactos y actividad.</p>
            <Button type="button" size="sm" variant="destructive" onClick={() => setConfirm(true)}>
              <Trash2 /> Eliminar cuenta
            </Button>
          </div>
        </CardContent>
      </form>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Eliminar esta cuenta?"
        description={`Se eliminará “${account.name}” con sus contactos y actividad. No se puede deshacer.`}
        onConfirm={async () => {
          const ok = await mutate(() => api.deleteAccount(account.id), "Cuenta eliminada");
          if (ok) router.replace("/prospectos");
        }}
      />
    </Card>
  );
}

export default function AccountPage() {
  const { id } = useParams<{ id: string }>();
  const { members } = useMembers();
  const { data: account, loading, error, reload } = useApi(id ? `account:${id}` : null, () => api.account(id));

  if (error && !account) {
    return (
      <div className="space-y-3">
        <BackLink />
        <ErrorState onRetry={reload} />
      </div>
    );
  }

  if (loading || !account) {
    return (
      <div className="space-y-3">
        <BackLink />
        <Skeleton className="h-8 w-72" />
        <div className="grid gap-3 lg:grid-cols-[1fr_24rem]">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );
  }

  const owner = account.owner ?? members.find((m) => m.id === account.owner_id) ?? null;

  return (
    <div className="space-y-3">
      <BackLink />
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-navy">
            {account.priority != null && (
              <span className="mr-2 rounded bg-brand/10 px-1.5 py-0.5 align-middle text-xs font-semibold text-brand-text">#{account.priority}</span>
            )}
            {account.name}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <LeadStatusBadge status={account.status} />
            <span>{ACCOUNT_KIND_LABEL[account.kind]}</span>
            {account.kind === "proyecto_abierto" && <span className="tabular-nums">· {formatBudgetUSD(account.budget_min_usd, account.budget_max_usd)}</span>}
            {(account.city || account.country) && <span>· {[account.city, account.country].filter(Boolean).join(", ")}</span>}
            <MemberAvatar member={owner} size="xs" showName />
            {account.conflict && (
              <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-1.5 py-0.5 font-semibold text-destructive">
                <Ban className="size-3" aria-hidden /> Conflicto de interés
              </span>
            )}
          </div>
        </div>
        {account.status !== "ganado" && <ConvertDialog account={account} />}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="space-y-3">
          <StatusPanel account={account} onChanged={reload} />
          <ActivityCard accountId={account.id} activities={account.activities ?? []} onChange={reload} defaultMemberId={account.owner_id} />
          <DataCard account={account} onSaved={reload} />
        </div>
        <div className="space-y-3">
          <QualificationCard account={account} onChanged={reload} />
          <MessagePanel account={account} onChanged={reload} />
          <ContactsCard accountId={account.id} contacts={account.contacts ?? []} onChange={reload} />
          {(account.projects ?? []).length > 0 && (
            <Card size="sm">
              <CardHeader>
                <CardTitle>Proyectos</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y">
                  {account.projects.map((p) => (
                    <li key={p.id}>
                      <Link href={`/proyectos/${p.id}`} className="flex items-center gap-2 py-2 text-sm hover:text-brand-text">
                        <MemberAvatar member={p.lead ?? members.find((m) => m.id === p.lead_id)} size="xs" />
                        <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                        <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">{formatCOP(p.amount_cop)}</span>
                        <ProjectStatusBadge status={p.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function BackLink() {
  return <HistoryBackLink href="/prospectos">Prospectos</HistoryBackLink>;
}

