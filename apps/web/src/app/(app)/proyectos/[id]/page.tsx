"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useState } from "react";
import { Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog } from "@/components/crm/confirm-button";
import { SelectField, toOptions } from "@/components/crm/field";
import { LineChips } from "@/components/crm/line-chips";
import { MemberAvatar } from "@/components/crm/member-avatar";
import { ErrorState } from "@/components/crm/states";
import { mutate, useApi } from "@/hooks/use-api";
import { useMembers } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { formatCOP, formatDate, isPastDate } from "@/lib/format";
import { BILLING_LABEL, PACKAGE_LABEL, PROJECT_STATUS_COLOR, PROJECT_STATUS_LABEL } from "@/lib/labels";
import { PROJECT_STATUSES, type ProjectStatus } from "@/lib/types";
import { HoursTab } from "./hours-tab";
import { QuoteTab, SplitTab } from "./money-tabs";
import { SummaryTab } from "./summary-tab";
import { TasksTab } from "./tasks-tab";
import { BackLink as HistoryBackLink, useUrlState } from "../../url-state";

const TABS = ["resumen", "tareas", "horas", "reparto", "cotizador"] as const;
type Tab = (typeof TABS)[number];
const parseTab = (sp: URLSearchParams): Tab => {
  const t = sp.get("tab");
  return (TABS as readonly string[]).includes(t ?? "") ? (t as Tab) : "resumen";
};
const serializeTab = (t: Tab) => new URLSearchParams(t === "resumen" ? {} : { tab: t });

function BackLink() {
  return <HistoryBackLink href="/proyectos">Proyectos</HistoryBackLink>;
}

function Loading() {
  return (
    <div className="space-y-3">
      <BackLink />
      <Skeleton className="h-8 w-80" />
      <Skeleton className="h-8 w-96" />
      <Skeleton className="h-96" />
    </div>
  );
}

export default function ProjectPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Project />
    </Suspense>
  );
}

function Project() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { members } = useMembers();
  const { data: project, loading, error, reload } = useApi(id ? `project:${id}` : null, () => api.project(id));
  const [tab, setTab] = useUrlState(parseTab, serializeTab);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  if (error && !project) {
    return (
      <div className="space-y-3">
        <BackLink />
        <ErrorState onRetry={reload} />
      </div>
    );
  }
  if (loading || !project) return <Loading />;

  async function changeStatus(status: ProjectStatus) {
    if (!project || status === project.status) return;
    setBusy(true);
    const ok = await mutate(() => api.changeProjectStatus(project.id, { status }), `Estado: ${PROJECT_STATUS_LABEL[status]}`);
    setBusy(false);
    if (ok) await reload();
  }

  const lead = project.lead ?? members.find((m) => m.id === project.lead_id) ?? null;
  const color = PROJECT_STATUS_COLOR[project.status];
  const lateDue = isPastDate(project.due_date) && !["entregado", "soporte", "cerrado", "cancelado"].includes(project.status);

  return (
    <div className="space-y-3">
      <BackLink />
      <div className="rounded-lg bg-navy p-3 text-white sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold sm:text-xl">{project.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/70">
              {project.account ? (
                <Link href={`/prospectos/${project.account.id}`} className="hover:text-white">
                  {project.account.name}
                </Link>
              ) : (
                <span>Sin cuenta</span>
              )}
              <span>{PACKAGE_LABEL[project.package]}</span>
              <span>{BILLING_LABEL[project.billing]}</span>
              <span className="tabular-nums">{formatCOP(project.amount_cop)}</span>
              {project.due_date &&
                (lateDue ? (
                  <span className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 font-semibold text-red-800">
                    <TriangleAlert className="size-3" aria-hidden /> Entrega {formatDate(project.due_date)} · vencida
                  </span>
                ) : (
                  <span>Entrega {formatDate(project.due_date)}</span>
                ))}
              <span className="inline-flex items-center gap-1 text-white">
                <MemberAvatar member={lead} size="xs" className="ring-navy" /> {lead?.full_name ?? "Sin responsable"}
              </span>
            </div>
            <div className="mt-2">
              <LineChips ids={project.service_line_ids} variant="onDark" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
            <SelectField
              aria-label="Estado del proyecto"
              className="w-48 rounded-lg bg-white text-foreground"
              value={project.status}
              disabled={busy}
              onChange={(v) => changeStatus(v as ProjectStatus)}
              options={toOptions(PROJECT_STATUS_LABEL, PROJECT_STATUSES)}
            />
            <Button
              size="icon-sm"
              variant="ghost"
              className="text-white/70 hover:bg-navy-light hover:text-white"
              onClick={() => setConfirm(true)}
              aria-label="Eliminar proyecto"
            >
              <Trash2 />
            </Button>
          </div>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(parseTab(new URLSearchParams({ tab: String(v) })))}>
        <div className="-mx-3 overflow-x-auto px-3 sm:mx-0 sm:px-0">
          <TabsList>
            <TabsTrigger value="resumen">Resumen</TabsTrigger>
            <TabsTrigger value="tareas">Tareas ({project.tasks?.length ?? 0})</TabsTrigger>
            <TabsTrigger value="horas">Horas</TabsTrigger>
            <TabsTrigger value="reparto">Reparto</TabsTrigger>
            <TabsTrigger value="cotizador">Cotizador</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="resumen">
          <SummaryTab project={project} onSaved={reload} />
        </TabsContent>
        <TabsContent value="tareas">
          <TasksTab project={project} onChange={reload} />
        </TabsContent>
        <TabsContent value="horas">
          <HoursTab project={project} onChange={reload} />
        </TabsContent>
        <TabsContent value="reparto">
          <SplitTab project={project} />
        </TabsContent>
        <TabsContent value="cotizador">
          <QuoteTab project={project} />
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Eliminar este proyecto?"
        description={`Se eliminará “${project.name}” con sus tareas y horas. No se puede deshacer.`}
        onConfirm={async () => {
          const ok = await mutate(() => api.deleteProject(project.id), "Proyecto eliminado");
          if (ok) router.replace("/proyectos");
        }}
      />
    </div>
  );
}
