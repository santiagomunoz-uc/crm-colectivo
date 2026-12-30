"use client";

import { useState } from "react";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/crm/confirm-button";
import { SelectField, toOptions } from "@/components/crm/field";
import { Meter } from "@/components/crm/meter";
import { EmptyState } from "@/components/crm/states";
import { mutate } from "@/hooks/use-api";
import { useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { isPastDate } from "@/lib/format";
import { TASK_STATUS_LABEL } from "@/lib/labels";
import { TASK_STATUSES, type ProjectDetail, type ProjectTask, type TaskInput, type TaskStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

export function TasksTab({ project, onChange }: { project: ProjectDetail; onChange: () => void }) {
  const { members } = useMembers();
  const [tasks, setTasks] = useState<ProjectTask[]>(project.tasks ?? []);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState(project.lead_id ?? "");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<ProjectTask | null>(null);

  // Mantener sincronizado con el servidor cuando el padre recarga
  const [seen, setSeen] = useState(project.tasks);
  if (seen !== project.tasks) {
    setSeen(project.tasks);
    setTasks(project.tasks ?? []);
  }

  const sorted = [...tasks].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
  const done = tasks.filter((t) => t.status === "hecho").length;
  const memberOptions = members.map((m) => ({ value: m.id, label: m.code }));

  async function patch(task: ProjectTask, body: TaskInput) {
    const prev = tasks;
    setTasks((list) => list.map((t) => (t.id === task.id ? { ...t, ...body } as ProjectTask : t)));
    const ok = await mutate(() => api.updateTask(task.id, body));
    if (!ok) setTasks(prev);
    else onChange();
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    const created = await mutate(
      () =>
        api.createTask(project.id, {
          title: title.trim(),
          assignee_id: assignee || null,
          due_date: due || null,
          position: tasks.length ? Math.max(...tasks.map((t) => t.position)) + 1 : 0,
        }),
      "Tarea agregada",
    );
    setBusy(false);
    if (created) {
      setTasks((list) => [...list, created]);
      setTitle("");
      setDue("");
      onChange();
    }
  }

  async function remove(task: ProjectTask) {
    const ok = await mutate(() => api.deleteTask(task.id), "Tarea eliminada");
    if (ok) {
      setTasks((list) => list.filter((t) => t.id !== task.id));
      onChange();
    }
  }

  return (
    <Card size="sm">
      <CardContent className="space-y-3">
        <div className="flex items-center gap-3 text-xs">
          <Meter value={done} max={Math.max(tasks.length, 1)} className="h-2 flex-1" label="Avance" />
          <span className="tabular-nums text-muted-foreground">
            {done}/{tasks.length} hechas
          </span>
        </div>

        <form onSubmit={add} className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/30 p-2 sm:grid-cols-[1fr_7rem_9rem_auto]">
          <Input
            className="col-span-2 sm:col-span-1"
            placeholder="Nueva tarea…"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Título de la tarea"
          />
          <SelectField aria-label="Asignada a" value={assignee} onChange={setAssignee} placeholder="Sin asignar" options={memberOptions} />
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Fecha límite" />
          <Button type="submit" disabled={busy || !title.trim()} className="col-span-2 sm:col-span-1">
            <Plus /> Agregar
          </Button>
        </form>

        {sorted.length === 0 ? (
          <EmptyState title="Sin tareas" description="Arma el checklist del proyecto: diagnóstico, entregables, acta de entrega…" />
        ) : (
          <ul className="divide-y">
            {sorted.map((t) => {
              const late = t.status !== "hecho" && isPastDate(t.due_date);
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                  <Checkbox
                    checked={t.status === "hecho"}
                    onCheckedChange={(v) => patch(t, { status: v === true ? "hecho" : "pendiente" })}
                    aria-label={`Marcar tarea ${t.title} como hecha`}
                  />
                  <span className={cn("min-w-0 flex-1 text-sm", t.status === "hecho" && "text-muted-foreground line-through")}>
                    {t.title}
                  </span>
                  <div className="flex w-full items-center gap-1.5 pl-6 sm:w-auto sm:pl-0">
                    <SelectField
                      size="sm"
                      aria-label={`Estado de ${t.title}`}
                      className="w-28"
                      value={t.status}
                      onChange={(v) => patch(t, { status: v as TaskStatus })}
                      options={toOptions(TASK_STATUS_LABEL, TASK_STATUSES)}
                    />
                    <SelectField
                      size="sm"
                      aria-label={`Asignada a (${t.title})`}
                      className="w-24"
                      value={t.assignee_id ?? ""}
                      onChange={(v) => patch(t, { assignee_id: v || null })}
                      placeholder="—"
                      options={memberOptions}
                    />
                    <Input
                      type="date"
                      className={cn("h-7 w-36 text-xs", late && "border-red-400 text-red-700")}
                      value={t.due_date ?? ""}
                      onChange={(e) => patch(t, { due_date: e.target.value || null })}
                      aria-label={`Fecha límite de ${t.title}${late ? " (vencida)" : ""}`}
                      aria-invalid={late || undefined}
                    />
                    {late && (
                      <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-red-700">
                        <TriangleAlert className="size-3" aria-hidden /> vencida
                      </span>
                    )}
                    <Button size="icon-xs" variant="ghost" onClick={() => setToDelete(t)} aria-label={`Eliminar tarea ${t.title}`}>
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="¿Eliminar tarea?"
        description={toDelete ? `Se eliminará “${toDelete.title}”. No se puede deshacer.` : undefined}
        onConfirm={async () => {
          if (toDelete) await remove(toDelete);
        }}
      />
    </Card>
  );
}
