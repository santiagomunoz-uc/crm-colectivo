"use client";

import { useState } from "react";
import { ArrowRight, Loader2, Mail, MessageSquare, NotebookPen, Phone, Repeat, Send, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField, toOptions } from "@/components/crm/field";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { LeadStatusBadge } from "@/components/crm/status-badge";
import { EmptyState } from "@/components/crm/states";
import { mutate } from "@/hooks/use-api";
import { useCurrentMember, useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { ACTIVITY_TYPE_LABEL, CHANNEL_LABEL, LOGGABLE_ACTIVITY_TYPES } from "@/lib/labels";
import type { Activity, ActivityType, ContactChannel } from "@/lib/types";

const ICON: Record<ActivityType, React.ComponentType<{ className?: string }>> = {
  mensaje: MessageSquare,
  llamada: Phone,
  correo: Mail,
  reunion: Users,
  nota: NotebookPen,
  cambio_estado: Repeat,
  propuesta: Send,
};

function localNow(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function ActivityTimeline({ activities }: { activities: Activity[] }) {
  const { members } = useMembers();
  if (activities.length === 0) return <EmptyState title="Sin actividad todavía" />;
  return (
    <ol className="relative space-y-3 border-l pl-4">
      {activities.map((a) => {
        const Icon = ICON[a.type] ?? NotebookPen;
        const member = a.member ?? members.find((m) => m.id === a.member_id) ?? null;
        return (
          <li key={a.id} className="relative">
            <span className="absolute top-0.5 -left-[25px] flex size-[18px] items-center justify-center rounded-full border bg-card">
              <Icon className="size-2.5 text-navy" />
            </span>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{ACTIVITY_TYPE_LABEL[a.type]}</span>
              {a.channel && <span>· {CHANNEL_LABEL[a.channel]}</span>}
              <span>· {formatDateTime(a.occurred_at)}</span>
              {member && <MemberAvatar member={member} size="xs" />}
            </div>
            {a.type === "cambio_estado" && a.to_status && (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {a.from_status && <LeadStatusBadge status={a.from_status} />}
                <ArrowRight className="size-3 text-muted-foreground" />
                <LeadStatusBadge status={a.to_status} />
              </div>
            )}
            {a.summary && <p className="mt-0.5 text-sm whitespace-pre-wrap">{a.summary}</p>}
          </li>
        );
      })}
    </ol>
  );
}

export function ActivityCard({
  accountId,
  projectId,
  activities,
  onChange,
  defaultMemberId,
}: {
  accountId?: string;
  projectId?: string;
  activities: Activity[];
  onChange: () => void;
  defaultMemberId?: string | null;
}) {
  const { members } = useMembers();
  const { member: me } = useCurrentMember();
  const [type, setType] = useState<ActivityType>("mensaje");
  const [channel, setChannel] = useState<string>("");
  const [memberId, setMemberId] = useState<string>("");
  const [summary, setSummary] = useState("");
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);

  const effectiveMember = memberId || me?.id || defaultMemberId || "";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!summary.trim()) return;
    setBusy(true);
    const ok = await mutate(
      () =>
        api.createActivity({
          account_id: accountId,
          project_id: projectId,
          member_id: effectiveMember || undefined,
          type,
          channel: (channel || undefined) as ContactChannel | undefined,
          summary: summary.trim(),
          occurred_at: when ? new Date(when).toISOString() : undefined,
        }),
      "Actividad registrada",
    );
    setBusy(false);
    if (ok) {
      setSummary("");
      setWhen("");
      onChange();
    }
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Actividad</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={submit} className="space-y-2 rounded-lg border bg-muted/30 p-2">
          <div className="flex flex-wrap gap-1">
            {LOGGABLE_ACTIVITY_TYPES.map((t) => {
              const Icon = ICON[t];
              return (
                <Button
                  key={t}
                  type="button"
                  size="xs"
                  variant={type === t ? "default" : "outline"}
                  onClick={() => setType(t)}
                  aria-pressed={type === t}
                >
                  <Icon /> {ACTIVITY_TYPE_LABEL[t]}
                </Button>
              );
            })}
          </div>
          <Textarea
            rows={2}
            placeholder="¿Qué pasó? (ej. “Envié mensaje por LinkedIn al jefe de mantenimiento”)"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            aria-label="Resumen"
          />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <SelectField size="sm" aria-label="Canal" value={channel} onChange={setChannel} placeholder="Canal (opcional)" options={toOptions(CHANNEL_LABEL)} />
            <SelectField
              size="sm"
              aria-label="Integrante"
              value={effectiveMember}
              onChange={setMemberId}
              placeholder="Integrante"
              options={members.map((m) => ({ value: m.id, label: m.code }))}
            />
            <Input
              type="datetime-local"
              className="h-7 text-xs"
              value={when}
              max={localNow()}
              onChange={(e) => setWhen(e.target.value)}
              aria-label="Fecha (opcional, por defecto ahora)"
              title="Fecha (por defecto ahora)"
            />
            <Button type="submit" size="sm" disabled={busy || !summary.trim()} aria-busy={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden />} Registrar
            </Button>
          </div>
        </form>
        <ActivityTimeline activities={activities} />
      </CardContent>
    </Card>
  );
}
