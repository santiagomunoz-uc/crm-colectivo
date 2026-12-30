import type { ViewMode } from "@/components/crm/view-toggle";
import { ACCOUNT_KIND_LABEL } from "@/lib/labels";
import { LEAD_STATUSES } from "@/lib/types";

export interface Filters {
  status: string;
  owner_id: string;
  kind: string;
  region: string;
  q: string;
  priority_only: boolean;
  due: boolean;
}

export const EMPTY: Filters = { status: "", owner_id: "", kind: "", region: "", q: "", priority_only: false, due: false };

export interface PageState extends Filters {
  /** null = sin elegir: tabla (también en celular). */
  view: ViewMode | null;
}

/** URL → estado. Parámetros: status, owner, kind, region, q, priority=1, due=1, view. */
export function parseProspectosParams(sp: URLSearchParams): PageState {
  const status = sp.get("status") ?? "";
  const kind = sp.get("kind") ?? "";
  const view = sp.get("view");
  return {
    status: (LEAD_STATUSES as readonly string[]).includes(status) ? status : "",
    owner_id: sp.get("owner") ?? "",
    kind: kind in ACCOUNT_KIND_LABEL ? kind : "",
    region: sp.get("region") ?? "",
    q: sp.get("q") ?? "",
    priority_only: sp.get("priority") === "1",
    due: sp.get("due") === "1",
    view: view === "tabla" || view === "kanban" ? view : null,
  };
}

/** Estado → URL (solo lo que no está vacío). */
export function serializeProspectosParams(st: PageState): URLSearchParams {
  const sp = new URLSearchParams();
  if (st.q.trim()) sp.set("q", st.q.trim());
  if (st.status) sp.set("status", st.status);
  if (st.owner_id) sp.set("owner", st.owner_id);
  if (st.kind) sp.set("kind", st.kind);
  if (st.region) sp.set("region", st.region);
  if (st.priority_only) sp.set("priority", "1");
  if (st.due) sp.set("due", "1");
  if (st.view) sp.set("view", st.view);
  return sp;
}

