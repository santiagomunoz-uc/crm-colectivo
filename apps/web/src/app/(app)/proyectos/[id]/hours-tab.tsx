"use client";

import { useState } from "react";
import { Loader2, Plus, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/crm/confirm-button";
import { Field, SelectField } from "@/components/crm/field";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { Meter } from "@/components/crm/meter";
import { EmptyState } from "@/components/crm/states";
import { mutate } from "@/hooks/use-api";
import { memberColor, useCurrentMember, useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { formatDate, formatHours, num, parseDecimal, todayISODate } from "@/lib/format";
import type { ProjectDetail, TimeEntry } from "@/lib/types";

export function HoursTab({ project, onChange }: { project: ProjectDetail; onChange: () => void }) {
  const { members } = useMembers();
  const { member: me } = useCurrentMember();
  const [memberId, setMemberId] = useState("");
  const [hours, setHours] = useState("");
  const [workedOn, setWorkedOn] = useState(todayISODate());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<TimeEntry | null>(null);

  const effectiveMember = memberId || me?.id || "";
  const entries = [...(project.time_entries ?? [])].sort((a, b) => b.worked_on.localeCompare(a.worked_on));
  const total = entries.reduce((acc, e) => acc + num(e.hours), 0);
  const estimated = num(project.estimated_hours);

  const perMember = members
    .map((m) => ({ member: m, hours: entries.filter((e) => e.member_id === m.id).reduce((a, e) => a + num(e.hours), 0) }))
    .filter((x) => x.hours > 0);
  const maxH = Math.max(1, ...perMember.map((x) => x.hours));
  const over = estimated > 0 && total > estimated;
  const parsedHours = parseDecimal(hours);
  const hoursValid = parsedHours !== null && parsedHours > 0;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const h = parseDecimal(hours);
    if (!effectiveMember || !h || h <= 0) return;
    setBusy(true);
    const ok = await mutate(
      () => api.createTimeEntry(project.id, { member_id: effectiveMember, hours: h, worked_on: workedOn || undefined, note: note.trim() || undefined }),
      "Horas registradas",
    );
    setBusy(false);
    if (ok) {
      setHours("");
      setNote("");
      onChange();
    }
  }

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <Card size="sm">
        <CardContent className="space-y-3">
          <form onSubmit={add} className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/30 p-2 sm:grid-cols-[8rem_6rem_9.5rem_1fr_auto] sm:items-end">
            <Field label="Integrante">
              <SelectField
                value={effectiveMember}
                onChange={setMemberId}
                placeholder="Elige…"
                options={members.map((m) => ({ value: m.id, label: `${m.code} · ${m.full_name.split(" ")[0]}` }))}
              />
            </Field>
            <Field label="Horas" htmlFor="h-hours">
              <Input id="h-hours" type="text" inputMode="decimal" placeholder="2,5" required aria-invalid={hours !== "" && !hoursValid} value={hours} onChange={(e) => setHours(e.target.value)} />
            </Field>
            <Field label="Fecha" htmlFor="h-date">
              <Input id="h-date" type="date" value={workedOn} onChange={(e) => setWorkedOn(e.target.value)} />
            </Field>
            <Field label="Nota" htmlFor="h-note">
              <Input id="h-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Qué se hizo" />
            </Field>
            <Button type="submit" disabled={busy || !effectiveMember || !hoursValid} aria-busy={busy} className="col-span-2 sm:col-span-1">
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Plus />} Registrar
            </Button>
          </form>

          {entries.length === 0 ? (
            <EmptyState title="Sin horas registradas" description="Las horas definen cómo se reparte el 80 % de ejecución." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Integrante</TableHead>
                  <TableHead className="text-right">Horas</TableHead>
                  <TableHead className="hidden sm:table-cell">Nota</TableHead>
                  <TableHead className="w-8" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((e) => {
                  const m = e.member ?? members.find((x) => x.id === e.member_id) ?? null;
                  const who = m?.full_name ?? "sin integrante";
                  return (
                    <TableRow key={e.id}>
                      <TableCell className="text-xs whitespace-nowrap">{formatDate(e.worked_on)}</TableCell>
                      <TableCell>
                        <MemberAvatar member={m} size="xs" showName />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatHours(e.hours)}</TableCell>
                      <TableCell className="hidden max-w-[16rem] truncate text-xs text-muted-foreground sm:table-cell">{e.note}</TableCell>
                      <TableCell>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Eliminar registro de horas: ${formatHours(e.hours)} de ${who}, ${formatDate(e.worked_on)}`}
                          onClick={() => setToDelete(e)}
                        >
                          <Trash2 />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Totales</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span>Registradas vs. estimadas</span>
              <span className="tabular-nums">
                <b>{formatHours(total)}</b> / {estimated ? formatHours(estimated) : "—"}
              </span>
            </div>
            <Meter
              value={total}
              max={Math.max(estimated, total, 1)}
              color={over ? "#A33B3B" : "#1C2A42"}
              label="Horas registradas vs. estimadas"
              className="h-2"
            />
            {over && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                <TriangleAlert className="size-3" aria-hidden /> Excedido +{formatHours(total - estimated)}
              </p>
            )}
          </div>
          {perMember.map(({ member, hours: h }) => (
            <div key={member.id} className="grid grid-cols-[1.5rem_1fr_3.5rem] items-center gap-2 text-xs">
              <MemberAvatar member={member} size="xs" />
              <Meter value={h} max={maxH} color={memberColor(member)} label={`Horas de ${member.full_name}`} className="h-2" />
              <span className="text-right tabular-nums">{formatHours(h)}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="¿Eliminar registro de horas?"
        description={
          toDelete
            ? `Se eliminarán ${formatHours(toDelete.hours)} del ${formatDate(toDelete.worked_on)}. Las horas definen el reparto del 80 % de ejecución. No se puede deshacer.`
            : undefined
        }
        onConfirm={async () => {
          if (!toDelete) return;
          const ok = await mutate(() => api.deleteTimeEntry(toDelete.id), "Registro eliminado");
          if (ok) onChange();
        }}
      />
    </div>
  );
}
