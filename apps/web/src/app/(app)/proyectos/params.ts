import type { ViewMode } from "@/components/crm/view-toggle";
import { PROJECT_STATUSES, type ProjectStatus } from "@/lib/types";

export interface ProyectosState {
  /** null = sin elegir: Kanban en escritorio, tabla en celular. */
  view: ViewMode | null;
  lead_id: string;
  status: ProjectStatus | "";
}

/** URL → estado. Parámetros: view, lead, status. */
export function parseProyectosParams(sp: URLSearchParams): ProyectosState {
  const view = sp.get("view");
  const status = sp.get("status") ?? "";
  return {
    view: view === "tabla" || view === "kanban" ? view : null,
    lead_id: sp.get("lead") ?? "",
    status: (PROJECT_STATUSES as readonly string[]).includes(status) ? (status as ProjectStatus) : "",
  };
}

export function serializeProyectosParams(st: ProyectosState): URLSearchParams {
  const sp = new URLSearchParams();
  if (st.status) sp.set("status", st.status);
  if (st.lead_id) sp.set("lead", st.lead_id);
  if (st.view) sp.set("view", st.view);
  return sp;
}
