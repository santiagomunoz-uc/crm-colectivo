// Cliente tipado de la API NestJS (CONTRACT.md → "API REST").
// La web nunca lee tablas: todo va a NEXT_PUBLIC_API_URL + /api/... con Authorization: Bearer <access_token>.

import { getSupabaseBrowserClient } from "./supabase/client";
import type {
  Account,
  AccountDetail,
  AccountInput,
  AccountKind,
  Activity,
  Batch,
  BatchUndoResult,
  Duplicate,
  DuplicateCheckInput,
  ImportRequest,
  ImportResponse,
  ProspectingSummary,
  ProspectSearchInput,
  ProspectSearchResponse,
  SearchQuota,
  ActivityInput,
  AiEngineInfo,
  AiEnginePrefs,
  AiJob,
  AiJobProgress,
  AiJobQueued,
  Contact,
  ContactInput,
  ConvertInput,
  Dashboard,
  DeleteResult,
  GeneratedMessage,
  GenerateMessageInput,
  LeadStatus,
  Member,
  MessageTemplate,
  AppNotification,
  NotificationsResponse,
  Project,
  ProjectDetail,
  ProjectInput,
  ProjectListItem,
  ProjectStatus,
  ProjectTask,
  ProjectWithRefs,
  ServiceLine,
  StatusChangeInput,
  StatusCount,
  TaskInput,
  TemplateInput,
  TimeEntry,
  TimeEntryInput,
} from "./types";

if (!process.env.NEXT_PUBLIC_API_URL && process.env.NODE_ENV === "production") {
  console.error("Falta NEXT_PUBLIC_API_URL: la web no sabe dónde está la API.");
}
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  details: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

/** Sondeo de trabajos del motor CLI */
export const AI_JOB_POLL_MS = 2_000;
/** Tope en el navegador: la API vence pendientes a los 3 min y en proceso a los 8 min (3 + 8 = 11); 12 min deja margen */
export const AI_JOB_CLIENT_TIMEOUT_MS = 12 * 60_000;
export const AI_JOB_EXPIRED_TEXT = "El motor de IA no respondió. Revisa que el worker esté encendido.";
export const AI_JOB_UNREADABLE_TEXT = "La IA devolvió una respuesta que no se pudo leer; intenta de nuevo";
export const AI_JOB_CLIENT_TIMEOUT_TEXT = "La IA tardó demasiado en responder. Intenta de nuevo.";

/** Trabajo de IA que terminó en `error` o `vencido`: `message` es el texto en español de la API. */
export class AiJobError extends ApiError {
  jobStatus: "error" | "vencido";
  constructor(jobStatus: "error" | "vencido", message: string, details?: unknown) {
    // 502 / 504 para que la interfaz los trate como fallos reintentables (no 503 de configuración)
    super(jobStatus === "vencido" ? 504 : 502, message, details);
    this.name = "AiJobError";
    this.jobStatus = jobStatus;
  }
}

function isQueued(data: unknown): data is AiJobQueued {
  return !!data && typeof data === "object" && typeof (data as { job_id?: unknown }).job_id === "string";
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? Object.assign(new Error("aborted"), { name: "AbortError" });
}

/** Espera `ms`; si `signal` se aborta, rechaza con el motivo del aborto (AbortError). */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortReason(signal));
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortReason(signal!));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

type Query = Record<string, string | number | boolean | null | undefined>;
type TokenGetter = () => Promise<string | null>;

function buildQuery(query?: Query): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    params.set(k, String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

function errorMessage(status: number, body: unknown): string {
  if (body && typeof body === "object" && "message" in body) {
    const m = (body as { message: unknown }).message;
    if (Array.isArray(m)) return m.join(" · ");
    if (typeof m === "string") return m;
  }
  if (status === 401) return "Tu sesión expiró. Vuelve a iniciar sesión.";
  if (status === 404) return "No se encontró el registro.";
  if (status === 0) return "No se pudo conectar con la API.";
  return `Error ${status} en la API`;
}

/** Fábrica: permite reutilizar el cliente en el navegador o en el servidor con otro `getToken`. */
export function createApi(getToken: TokenGetter) {
  /** Petición cruda: devuelve también el código HTTP (202 = trabajo encolado para el motor CLI). */
  async function send<T>(
    method: string,
    path: string,
    opts: { query?: Query; body?: unknown; signal?: AbortSignal } = {},
  ): Promise<{ status: number; data: T }> {
    const token = await getToken();
    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";

    let res: Response;
    try {
      res = await fetch(`${API_URL}/api${path}${buildQuery(opts.query)}`, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        cache: "no-store",
        signal: opts.signal,
      });
    } catch (e) {
      // Cancelado por quien llama (AbortController): se propaga tal cual para distinguirlo de un fallo de red.
      if (opts.signal?.aborted) throw e;
      throw new ApiError(0, errorMessage(0, null), e);
    }

    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    if (!res.ok) {
      if ((res.status === 401 || res.status === 403) && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
        // Cerrar la sesión local primero: si no, el middleware ve la cookie válida y devuelve a "/" (bucle).
        const { getSupabaseBrowserClient } = await import("./supabase/client");
        await getSupabaseBrowserClient().auth.signOut().catch(() => undefined);
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.assign(`/login?next=${next}${res.status === 403 ? "&denied=1" : ""}`);
      }
      throw new ApiError(res.status, errorMessage(res.status, data), data);
    }
    return { status: res.status, data: data as T };
  }

  async function request<T>(
    method: string,
    path: string,
    opts: { query?: Query; body?: unknown; signal?: AbortSignal } = {},
  ): Promise<T> {
    return (await send<T>(method, path, opts)).data;
  }

  /**
   * Espera un trabajo del motor CLI: consulta `GET /ai/jobs/:id` cada 2 s hasta `listo`, `error` o `vencido`
   * (máximo 6 min en el navegador). `signal` deja de esperar (el worker puede terminarlo igual).
   */
  async function waitForJob<T>(jobId: string, signal?: AbortSignal, onStatus?: (s: AiJobProgress) => void): Promise<T> {
    const deadline = Date.now() + AI_JOB_CLIENT_TIMEOUT_MS;
    let last: AiJobProgress = "pendiente";
    let networkFailures = 0;
    onStatus?.(last);
    for (;;) {
      await sleep(AI_JOB_POLL_MS, signal);
      let job: AiJob<T>;
      try {
        job = await request<AiJob<T>>("GET", `/ai/jobs/${encodeURIComponent(jobId)}`, { signal });
        networkFailures = 0;
      } catch (e) {
        // Un corte de red momentáneo no corta la espera (el trabajo sigue en el worker)
        if (!signal?.aborted && e instanceof ApiError && e.status === 0 && ++networkFailures < 3) {
          if (Date.now() >= deadline) throw new AiJobError("vencido", AI_JOB_CLIENT_TIMEOUT_TEXT);
          continue;
        }
        throw e;
      }
      if (job.status === "listo") {
        if (job.result == null) throw new AiJobError("error", AI_JOB_UNREADABLE_TEXT, job);
        return job.result;
      }
      if (job.status === "error" || job.status === "vencido") {
        throw new AiJobError(job.status, job.error || (job.status === "vencido" ? AI_JOB_EXPIRED_TEXT : AI_JOB_UNREADABLE_TEXT), job);
      }
      if (job.status !== last) {
        last = job.status;
        onStatus?.(last);
      }
      if (Date.now() >= deadline) throw new AiJobError("vencido", AI_JOB_CLIENT_TIMEOUT_TEXT, job);
    }
  }

  /** POST de IA: 200 → respuesta final (motor `api`); 202 `{ job_id }` → espera el trabajo (motor `cli`). */
  async function runAi<T>(path: string, body: unknown, signal?: AbortSignal, onStatus?: (s: AiJobProgress) => void): Promise<T> {
    const { status, data } = await send<T | AiJobQueued>("POST", path, { body, signal });
    if (status === 202 && isQueued(data)) return waitForJob<T>(data.job_id, signal, onStatus);
    return data as T;
  }

  const get = <T>(path: string, query?: Query) => request<T>("GET", path, { query });
  const post = <T>(path: string, body?: unknown) => request<T>("POST", path, { body: body ?? {} });
  const patch = <T>(path: string, body: unknown) => request<T>("PATCH", path, { body });
  const del = (path: string) => request<DeleteResult>("DELETE", path);

  return {
    request,
    health: () => get<{ ok: boolean }>("/health"),

    // Catálogos
    members: () => get<Member[]>("/members"),
    serviceLines: () => get<ServiceLine[]>("/service-lines"),
    templates: () => get<MessageTemplate[]>("/templates"),
    createTemplate: (body: TemplateInput) => post<MessageTemplate>("/templates", body),
    updateTemplate: (id: string, body: TemplateInput) => patch<MessageTemplate>(`/templates/${id}`, body),
    deleteTemplate: (id: string) => request<{ ok: true }>("DELETE", `/templates/${id}`),
    dashboard: () => get<Dashboard>("/dashboard"),

    // Cuentas
    accounts: (q?: {
      status?: LeadStatus;
      owner_id?: string;
      kind?: AccountKind;
      region?: string;
      q?: string;
      priority_only?: boolean;
      due?: boolean;
    }) => get<Account[]>("/accounts", q),
    pipeline: () => get<StatusCount<LeadStatus>[]>("/accounts/pipeline"),
    account: (id: string) => get<AccountDetail>(`/accounts/${id}`),
    createAccount: (body: AccountInput) => post<Account>("/accounts", body),
    updateAccount: (id: string, body: AccountInput) => patch<Account>(`/accounts/${id}`, body),
    deleteAccount: (id: string) => del(`/accounts/${id}`),
    changeAccountStatus: (id: string, body: StatusChangeInput) => post<Account>(`/accounts/${id}/status`, body),
    convertAccount: (id: string, body: ConvertInput) => post<Project>(`/accounts/${id}/convert`, body),
    /** Proyecto abierto: marca que sigue abierto (verified_at = now) */
    verifyAccount: (id: string) => post<Account>(`/accounts/${id}/verify`),

    // Prospección
    prospectingSummary: () => get<ProspectingSummary>("/prospecting/summary"),
    checkDuplicates: (body: DuplicateCheckInput) => post<{ duplicates: Duplicate[] }>("/prospecting/check", body),
    importProspects: (body: ImportRequest) => post<ImportResponse>("/prospecting/import", body),
    importBatches: () => get<Batch[]>("/prospecting/batches"),
    undoBatch: (id: string) => request<BatchUndoResult>("DELETE", `/prospecting/batches/${id}`),
    /**
     * Búsqueda en internet con IA. Motor `api`: 200 directo; motor `cli`: 202 y se espera el trabajo (hasta 5 min).
     * `signal` deja de esperar; `onStatus` informa 'pendiente' / 'en_proceso'. 503 sin clave, 429 límite diario, 502 fallo.
     */
    searchProspects: (body: ProspectSearchInput, signal?: AbortSignal, onStatus?: (s: AiJobProgress) => void) =>
      runAi<ProspectSearchResponse>("/prospecting/search", body, signal, onStatus),
    searchQuota: () => get<SearchQuota>("/prospecting/search/quota"),

    // Generador de mensajes con IA (no guarda nada; 503 sin ANTHROPIC_API_KEY, 429 límite, 502 fallo del modelo).
    // Con motor `cli` responde 202 y se espera el trabajo como en la búsqueda.
    generateMessage: (body: GenerateMessageInput, signal?: AbortSignal, onStatus?: (s: AiJobProgress) => void) =>
      runAi<GeneratedMessage>("/ai/message", body, signal, onStatus),
    /** Motor de IA activo y workers vistos (GET /api/ai/engine) */
    aiEngine: () => get<AiEngineInfo>("/ai/engine"),
    aiJob: <T = unknown>(id: string) => get<AiJob<T>>(`/ai/jobs/${encodeURIComponent(id)}`),
    /** Motor de IA preferido del integrante (se guarda en su usuario de Supabase Auth). */
    aiEnginePrefs: () => get<AiEnginePrefs>("/me/ai-engines"),
    updateAiEnginePrefs: (body: Partial<AiEnginePrefs>) => request<AiEnginePrefs>("PUT", "/me/ai-engines", { body }),

    // Notificaciones (solo las del integrante autenticado)
    notifications: (q?: { unread?: boolean; limit?: number }) => get<NotificationsResponse>("/notifications", q),
    readNotification: (id: string) => post<AppNotification>(`/notifications/${encodeURIComponent(id)}/read`),
    readAllNotifications: () => post<{ updated: number; unread: number }>("/notifications/read-all"),

    // Contactos
    createContact: (accountId: string, body: ContactInput) => post<Contact>(`/accounts/${accountId}/contacts`, body),
    updateContact: (id: string, body: ContactInput) => patch<Contact>(`/contacts/${id}`, body),
    deleteContact: (id: string) => del(`/contacts/${id}`),

    // Actividades
    activities: (q: { account_id?: string; project_id?: string }) => get<Activity[]>("/activities", q),
    createActivity: (body: ActivityInput) => post<Activity>("/activities", body),

    // Proyectos
    projects: (q?: { status?: ProjectStatus; lead_id?: string; account_id?: string }) =>
      get<ProjectListItem[]>("/projects", q),
    project: (id: string) => get<ProjectDetail>(`/projects/${id}`),
    createProject: (body: ProjectInput) => post<ProjectWithRefs>("/projects", body),
    updateProject: (id: string, body: ProjectInput) => patch<ProjectWithRefs>(`/projects/${id}`, body),
    deleteProject: (id: string) => del(`/projects/${id}`),
    changeProjectStatus: (id: string, body: { status: ProjectStatus; note?: string }) =>
      post<ProjectWithRefs>(`/projects/${id}/status`, body),

    // Tareas
    createTask: (projectId: string, body: TaskInput) => post<ProjectTask>(`/projects/${projectId}/tasks`, body),
    updateTask: (id: string, body: TaskInput) => patch<ProjectTask>(`/tasks/${id}`, body),
    deleteTask: (id: string) => del(`/tasks/${id}`),

    // Horas
    createTimeEntry: (projectId: string, body: TimeEntryInput) =>
      post<TimeEntry>(`/projects/${projectId}/time-entries`, body),
    deleteTimeEntry: (id: string) => del(`/time-entries/${id}`),
  };
}

export type Api = ReturnType<typeof createApi>;

/** Token del navegador (sesión de Supabase Auth guardada en cookies). */
async function browserToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const { data } = await getSupabaseBrowserClient().auth.getSession();
  return data.session?.access_token ?? null;
}

/** Cliente para componentes del navegador. */
export const api = createApi(browserToken);

export function describeError(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Ocurrió un error inesperado";
}
