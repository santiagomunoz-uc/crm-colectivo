import { mockLocation, restoreLocation } from "@/test/location";

const calls: string[] = [];
const signOut = jest.fn(async () => {
  calls.push("signOut");
  return { error: null };
});
const getSession = jest.fn(async () => ({ data: { session: { access_token: "tok-navegador" } } }));

jest.mock("./supabase/client", () => ({
  getSupabaseBrowserClient: () => ({ auth: { signOut, getSession } }),
}));

import { AI_JOB_CLIENT_TIMEOUT_TEXT, AiJobError, api, ApiError, API_URL, createApi, describeError } from "./api";

type FetchMock = jest.Mock<Promise<Response>, [string, RequestInit]>;

function respond(status: number, body?: unknown, raw?: string): Response {
  const text = raw ?? (body === undefined ? "" : JSON.stringify(body));
  return { ok: status >= 200 && status < 300, status, text: async () => text } as Response;
}

let fetchMock: FetchMock;

beforeEach(() => {
  calls.length = 0;
  signOut.mockClear();
  getSession.mockClear();
  fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>(async () => respond(200, { ok: true }));
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => restoreLocation());

const lastCall = () => fetchMock.mock.calls[fetchMock.mock.calls.length - 1];

describe("URL, cabeceras y cuerpo", () => {
  it("API_URL sale de NEXT_PUBLIC_API_URL sin barra final", () => {
    expect(API_URL).toBe("http://api.test");
  });

  it("arma NEXT_PUBLIC_API_URL + /api + ruta, con Bearer del getter", async () => {
    const client = createApi(async () => "abc123");
    await client.members();
    const [url, init] = lastCall();
    expect(url).toBe("http://api.test/api/members");
    expect(init.method).toBe("GET");
    expect(init.cache).toBe("no-store");
    expect(init.headers).toEqual({ Accept: "application/json", Authorization: "Bearer abc123" });
    expect(init.body).toBeUndefined();
  });

  it("sin token no manda Authorization", async () => {
    await createApi(async () => null).health();
    expect((lastCall()[1].headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("el cliente del navegador usa el access_token de la sesión de Supabase", async () => {
    await api.dashboard();
    expect(getSession).toHaveBeenCalled();
    expect((lastCall()[1].headers as Record<string, string>).Authorization).toBe("Bearer tok-navegador");
  });

  it("query string descarta undefined/null/''/false y conserva true y números", async () => {
    const client = createApi(async () => "t");
    await client.accounts({ status: "contactado", owner_id: undefined, q: "", priority_only: false, due: true, region: "Europa" });
    expect(lastCall()[0]).toBe("http://api.test/api/accounts?status=contactado&due=true&region=Europa");

    await client.request("GET", "/x", { query: { a: null, b: 0, c: "x y&z" } });
    expect(lastCall()[0]).toBe("http://api.test/api/x?b=0&c=x+y%26z");

    await client.accounts({});
    expect(lastCall()[0]).toBe("http://api.test/api/accounts");
  });

  it("POST/PATCH mandan JSON con Content-Type", async () => {
    const client = createApi(async () => "t");
    await client.changeAccountStatus("acc-1", { status: "contactado", note: "hola" });
    let [url, init] = lastCall();
    expect(url).toBe("http://api.test/api/accounts/acc-1/status");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body as string)).toEqual({ status: "contactado", note: "hola" });

    await client.updateProject("p-1", { amount_cop: null });
    [url, init] = lastCall();
    expect(url).toBe("http://api.test/api/projects/p-1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({ amount_cop: null });
  });

  it("POST sin cuerpo manda {}", async () => {
    await createApi(async () => "t").request("POST", "/z", { body: {} });
    expect(lastCall()[1].body).toBe("{}");
  });

  it("DELETE no manda cuerpo ni Content-Type", async () => {
    await createApi(async () => "t").deleteTask("t-9");
    const [url, init] = lastCall();
    expect(url).toBe("http://api.test/api/tasks/t-9");
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
  });

  it("rutas de todos los métodos del cliente", async () => {
    const c = createApi(async () => "t");
    const cases: [() => Promise<unknown>, string, string][] = [
      [() => c.serviceLines(), "GET", "/service-lines"],
      [() => c.templates(), "GET", "/templates"],
      [() => c.pipeline(), "GET", "/accounts/pipeline"],
      [() => c.account("a1"), "GET", "/accounts/a1"],
      [() => c.createAccount({ name: "X" }), "POST", "/accounts"],
      [() => c.updateAccount("a1", { city: "Bogotá" }), "PATCH", "/accounts/a1"],
      [() => c.deleteAccount("a1"), "DELETE", "/accounts/a1"],
      [() => c.convertAccount("a1", { name: "P" }), "POST", "/accounts/a1/convert"],
      [() => c.createContact("a1", { full_name: "Ana" }), "POST", "/accounts/a1/contacts"],
      [() => c.updateContact("c1", { email: "a@b.co" }), "PATCH", "/contacts/c1"],
      [() => c.deleteContact("c1"), "DELETE", "/contacts/c1"],
      [() => c.activities({ account_id: "a1" }), "GET", "/activities?account_id=a1"],
      [() => c.createActivity({ type: "nota", summary: "s" }), "POST", "/activities"],
      [() => c.projects({ status: "en_curso" }), "GET", "/projects?status=en_curso"],
      [() => c.project("p1"), "GET", "/projects/p1"],
      [() => c.createProject({ name: "P" }), "POST", "/projects"],
      [() => c.deleteProject("p1"), "DELETE", "/projects/p1"],
      [() => c.changeProjectStatus("p1", { status: "entregado" }), "POST", "/projects/p1/status"],
      [() => c.createTask("p1", { title: "T" }), "POST", "/projects/p1/tasks"],
      [() => c.updateTask("t1", { status: "hecho" }), "PATCH", "/tasks/t1"],
      [() => c.createTimeEntry("p1", { member_id: "m", hours: 2 }), "POST", "/projects/p1/time-entries"],
      [() => c.deleteTimeEntry("e1"), "DELETE", "/time-entries/e1"],
    ];
    for (const [fn, method, path] of cases) {
      await fn();
      expect([lastCall()[1].method, lastCall()[0]]).toEqual([method, `http://api.test/api${path}`]);
    }
  });
});

describe("búsqueda de prospectos con IA", () => {
  it("POST /prospecting/search con cuerpo y señal; GET de la cuota", async () => {
    const c = createApi(async () => "t");
    const ctrl = new AbortController();
    const body = { query: "Talleres CNC en México", region: "Latinoamérica" as const, max_results: 10 };
    await c.searchProspects(body, ctrl.signal);
    expect(lastCall()[0]).toBe("http://api.test/api/prospecting/search");
    expect(lastCall()[1].method).toBe("POST");
    expect(JSON.parse(lastCall()[1].body as string)).toEqual(body);
    expect(lastCall()[1].signal).toBe(ctrl.signal);
    await c.searchQuota();
    expect([lastCall()[1].method, lastCall()[0]]).toEqual(["GET", "http://api.test/api/prospecting/search/quota"]);
  });

  it("cancelada → propaga el AbortError (no ApiError de red)", async () => {
    const ctrl = new AbortController();
    const abortErr = Object.assign(new Error("aborted"), { name: "AbortError" });
    fetchMock.mockImplementationOnce(async () => {
      ctrl.abort();
      throw abortErr;
    });
    const err = await createApi(async () => "t").searchProspects({ query: "x".repeat(12) }, ctrl.signal).catch((e) => e);
    expect(err).toBe(abortErr);
    expect(err).not.toBeInstanceOf(ApiError);
  });
});

describe("respuestas", () => {
  it("devuelve el JSON parseado", async () => {
    fetchMock.mockResolvedValueOnce(respond(200, [{ id: "m1" }]));
    await expect(createApi(async () => "t").members()).resolves.toEqual([{ id: "m1" }]);
  });
  it("cuerpo vacío → null; texto no JSON → texto", async () => {
    fetchMock.mockResolvedValueOnce(respond(200, undefined));
    await expect(createApi(async () => "t").health()).resolves.toBeNull();
    fetchMock.mockResolvedValueOnce(respond(200, undefined, "pong"));
    await expect(createApi(async () => "t").health()).resolves.toBe("pong");
  });
});

describe("mensajes de error", () => {
  const client = () => createApi(async () => "t");

  it("une los mensajes de validación de Nest (array)", async () => {
    fetchMock.mockResolvedValueOnce(respond(400, { statusCode: 400, message: ["name should not be empty", "hours must be positive"] }));
    const err = await client().createAccount({}).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(err.message).toBe("name should not be empty · hours must be positive");
    expect(err.details).toEqual({ statusCode: 400, message: ["name should not be empty", "hours must be positive"] });
  });

  it("usa message string", async () => {
    fetchMock.mockResolvedValueOnce(respond(404, { message: "Cuenta no existe" }));
    await expect(client().account("x")).rejects.toThrow("Cuenta no existe");
  });

  it("mensajes por defecto según el estado", async () => {
    fetchMock.mockResolvedValueOnce(respond(404, {}));
    await expect(client().account("x")).rejects.toThrow("No se encontró el registro.");
    fetchMock.mockResolvedValueOnce(respond(500, undefined, "<html>boom</html>"));
    await expect(client().account("x")).rejects.toThrow("Error 500 en la API");
  });

  it("fallo de red → ApiError status 0", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const err = await client().members().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.message).toBe("No se pudo conectar con la API.");
  });

  it("describeError", () => {
    expect(describeError(new ApiError(400, "malo"))).toBe("malo");
    expect(describeError(new Error("otro"))).toBe("otro");
    expect(describeError("x")).toBe("Ocurrió un error inesperado");
  });
});

describe("401/403 en el navegador", () => {
  it("401: cierra sesión de Supabase ANTES de redirigir a /login?next=…", async () => {
    const loc = mockLocation("/prospectos?status=frio");
    loc.assign.mockImplementation(() => calls.push("assign"));
    fetchMock.mockResolvedValueOnce(respond(401, { message: "Unauthorized" }));

    const err = await createApi(async () => "t").accounts().catch((e) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(401);
    expect(calls).toEqual(["signOut", "assign"]);
    expect(loc.assign).toHaveBeenCalledWith(`/login?next=${encodeURIComponent("/prospectos?status=frio")}`);
  });

  it("403: agrega &denied=1", async () => {
    const loc = mockLocation("/proyectos/p1");
    fetchMock.mockResolvedValueOnce(respond(403, { message: "Forbidden" }));
    await createApi(async () => "t").project("p1").catch(() => undefined);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(loc.assign).toHaveBeenCalledWith("/login?next=%2Fproyectos%2Fp1&denied=1");
  });

  it("si signOut falla igual redirige", async () => {
    const loc = mockLocation("/");
    signOut.mockRejectedValueOnce(new Error("offline"));
    fetchMock.mockResolvedValueOnce(respond(401, {}));
    const err = await createApi(async () => "t").dashboard().catch((e) => e);
    expect(err.message).toBe("Tu sesión expiró. Vuelve a iniciar sesión.");
    expect(loc.assign).toHaveBeenCalledWith("/login?next=%2F");
  });

  it("ya en /login no redirige ni cierra sesión", async () => {
    const loc = mockLocation("/login?next=%2F");
    fetchMock.mockResolvedValueOnce(respond(401, {}));
    await expect(createApi(async () => "t").members()).rejects.toBeInstanceOf(ApiError);
    expect(signOut).not.toHaveBeenCalled();
    expect(loc.assign).not.toHaveBeenCalled();
  });

  it("otros errores (400/404/500) no redirigen", async () => {
    const loc = mockLocation("/prospectos");
    for (const status of [400, 404, 500]) {
      fetchMock.mockResolvedValueOnce(respond(status, {}));
      await createApi(async () => "t").members().catch(() => undefined);
    }
    expect(signOut).not.toHaveBeenCalled();
    expect(loc.assign).not.toHaveBeenCalled();
  });
});

describe("plantillas y generador con IA", () => {
  const client = () => createApi(async () => "t");

  it("createTemplate / updateTemplate / deleteTemplate usan POST, PATCH y DELETE en /templates", async () => {
    const body = { name: "Flotas", language: "es" as const, audience: "general" as const, body: "Hola [nombre]" };
    await client().createTemplate(body);
    expect(lastCall()[0]).toBe("http://api.test/api/templates");
    expect(lastCall()[1].method).toBe("POST");
    expect(JSON.parse(lastCall()[1].body as string)).toEqual(body);

    await client().updateTemplate("t-1", { name: "Otra" });
    expect(lastCall()[0]).toBe("http://api.test/api/templates/t-1");
    expect(lastCall()[1].method).toBe("PATCH");
    expect(JSON.parse(lastCall()[1].body as string)).toEqual({ name: "Otra" });

    await client().deleteTemplate("t-1");
    expect(lastCall()[0]).toBe("http://api.test/api/templates/t-1");
    expect(lastCall()[1].method).toBe("DELETE");
    expect(lastCall()[1].body).toBeUndefined();
  });

  it("generateMessage hace POST /ai/message con el cuerpo tal cual", async () => {
    const out = { subject: null, body: "Hola", language: "es", channel: "whatsapp", step: "primer_contacto", missing: [], model: "claude-opus-5-5" };
    fetchMock.mockResolvedValueOnce(respond(201, out));
    const input = { account_id: "acc-1", step: "primer_contacto" as const, channel: "whatsapp" as const, language: "es" as const };
    await expect(client().generateMessage(input)).resolves.toEqual(out);
    expect(lastCall()[0]).toBe("http://api.test/api/ai/message");
    expect(lastCall()[1].method).toBe("POST");
    expect(JSON.parse(lastCall()[1].body as string)).toEqual(input);
  });

  it.each([
    [503, "El generador con IA no está configurado"],
    [429, "Demasiadas solicitudes, espera un momento"],
    [502, "No se pudo generar el mensaje; intenta de nuevo"],
  ])("error %i: el mensaje de la API llega tal cual", async (status, message) => {
    fetchMock.mockResolvedValueOnce(respond(status, { statusCode: status, message }));
    const err = await client().generateMessage({ account_id: "a", step: "seguimiento_1" }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(status);
    expect(err.message).toBe(message);
  });
});

describe("motor de IA por CLI: 202 → sondeo de /ai/jobs/:id", () => {
  const client = () => createApi(async () => "t");
  const MSG = { subject: null, body: "Hola, [nombre]", language: "es", channel: "whatsapp", step: "primer_contacto", missing: ["[nombre]"], model: "claude" };
  const SEARCH = { query: "Talleres CNC en México", model: "claude", searches_used: 3, remaining_today: 4, candidates: [] };
  const queued = respond(202, { job_id: "job-1", status: "pendiente", engine: "cli" });
  const job = (status: string, over: Record<string, unknown> = {}) =>
    respond(200, { id: "job-1", kind: "mensaje", status, created_at: "2026-12-22T15:00:00Z", started_at: null, finished_at: null, error: null, result: null, ...over });

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("mensaje: encola, sondea cada 2 s, informa en_proceso y resuelve con result", async () => {
    fetchMock
      .mockResolvedValueOnce(queued)
      .mockResolvedValueOnce(job("pendiente"))
      .mockResolvedValueOnce(job("en_proceso"))
      .mockResolvedValueOnce(job("listo", { result: MSG }));
    const onStatus = jest.fn();
    const p = client().generateMessage({ account_id: "a", step: "primer_contacto" }, undefined, onStatus);
    await jest.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onStatus).toHaveBeenLastCalledWith("pendiente");
    await jest.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledTimes(1); // todavía no sondea
    await jest.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect([lastCall()[1].method, lastCall()[0]]).toEqual(["GET", "http://api.test/api/ai/jobs/job-1"]);
    await jest.advanceTimersByTimeAsync(2_000);
    expect(onStatus).toHaveBeenLastCalledWith("en_proceso");
    expect(onStatus).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(2_000);
    await expect(p).resolves.toEqual(MSG);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("búsqueda: 202 → listo resuelve con la forma de /prospecting/search y pasa la señal", async () => {
    const ctrl = new AbortController();
    fetchMock.mockResolvedValueOnce(queued).mockResolvedValueOnce(job("listo", { kind: "busqueda", result: SEARCH }));
    const p = client().searchProspects({ query: "Talleres CNC en México" }, ctrl.signal);
    await jest.advanceTimersByTimeAsync(2_000);
    await expect(p).resolves.toEqual(SEARCH);
    expect(lastCall()[1].signal).toBe(ctrl.signal);
  });

  it("200 directo (motor api) no sondea", async () => {
    fetchMock.mockResolvedValueOnce(respond(200, SEARCH));
    const onStatus = jest.fn();
    await expect(client().searchProspects({ query: "Talleres CNC en México" }, undefined, onStatus)).resolves.toEqual(SEARCH);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onStatus).not.toHaveBeenCalled();
  });

  it.each([
    ["error", "La IA devolvió una respuesta que no se pudo leer; intenta de nuevo", 502],
    ["vencido", "El motor de IA no respondió. Revisa que el worker esté encendido.", 504],
  ])("trabajo %s → AiJobError con el texto de la API", async (status, message, code) => {
    fetchMock.mockResolvedValueOnce(queued).mockResolvedValueOnce(job(status, { error: message }));
    const p = client().generateMessage({ account_id: "a", step: "primer_contacto" }).catch((e) => e);
    await jest.advanceTimersByTimeAsync(2_000);
    const err = await p;
    expect(err).toBeInstanceOf(AiJobError);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.jobStatus).toBe(status);
    expect(err.status).toBe(code);
    expect(err.message).toBe(message);
  });

  it("abortar deja de sondear y propaga el AbortError", async () => {
    const ctrl = new AbortController();
    fetchMock.mockResolvedValueOnce(queued).mockResolvedValue(job("en_proceso"));
    const p = client().searchProspects({ query: "Talleres CNC en México" }, ctrl.signal).catch((e) => e);
    await jest.advanceTimersByTimeAsync(4_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    ctrl.abort();
    const err = await p;
    expect(err).not.toBeInstanceOf(ApiError);
    expect((err as Error).name).toBe("AbortError");
    await jest.advanceTimersByTimeAsync(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("un corte de red momentáneo no corta la espera", async () => {
    fetchMock
      .mockResolvedValueOnce(queued)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(job("listo", { result: MSG }));
    const p = client().generateMessage({ account_id: "a", step: "primer_contacto" });
    await jest.advanceTimersByTimeAsync(4_000);
    await expect(p).resolves.toEqual(MSG);
  });

  it("tope de 12 min en el navegador (después de que la API venza el trabajo)", async () => {
    fetchMock.mockResolvedValueOnce(queued).mockResolvedValue(job("en_proceso"));
    const p = client().generateMessage({ account_id: "a", step: "primer_contacto" }).catch((e) => e);
    let settled = false;
    void p.then(() => (settled = true));
    await jest.advanceTimersByTimeAsync(11 * 60_000);
    // A los 11 min (3 pendiente + 8 en proceso) el navegador sigue esperando a la API.
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(60_000 + 2_000);
    const err = await p;
    expect(err).toBeInstanceOf(AiJobError);
    expect(err.message).toBe(AI_JOB_CLIENT_TIMEOUT_TEXT);
  });

  it("aiEngine → GET /ai/engine", async () => {
    jest.useRealTimers();
    const info = { engine: "cli", online: true, workers: [] };
    fetchMock.mockResolvedValueOnce(respond(200, info));
    await expect(client().aiEngine()).resolves.toEqual(info);
    expect([lastCall()[1].method, lastCall()[0]]).toEqual(["GET", "http://api.test/api/ai/engine"]);
  });
});

describe("notificaciones", () => {
  const client = () => createApi(async () => "t");

  it("GET /notifications con unread y limit; sin query si no se pasan", async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { items: [], unread: 0 }));
    await expect(client().notifications()).resolves.toEqual({ items: [], unread: 0 });
    expect([lastCall()[1].method, lastCall()[0]]).toEqual(["GET", "http://api.test/api/notifications"]);
    await client().notifications({ unread: true, limit: 10 });
    expect(lastCall()[0]).toBe("http://api.test/api/notifications?unread=true&limit=10");
  });

  it("POST /notifications/:id/read y /notifications/read-all", async () => {
    await client().readNotification("n 1");
    expect([lastCall()[1].method, lastCall()[0]]).toEqual(["POST", "http://api.test/api/notifications/n%201/read"]);
    await client().readAllNotifications();
    expect([lastCall()[1].method, lastCall()[0]]).toEqual(["POST", "http://api.test/api/notifications/read-all"]);
  });
});

describe("preferencia de motor de IA", () => {
  it("GET /me/ai-engines y PUT con el cuerpo parcial", async () => {
    const client = createApi(async () => "t");
    fetchMock.mockResolvedValueOnce(respond(200, { busqueda: "auto", mensaje: "claude" }));
    await expect(client.aiEnginePrefs()).resolves.toEqual({ busqueda: "auto", mensaje: "claude" });
    expect(lastCall()[0]).toBe("http://api.test/api/me/ai-engines");
    expect(lastCall()[1].method).toBe("GET");

    fetchMock.mockResolvedValueOnce(respond(200, { busqueda: "antigravity", mensaje: "claude" }));
    await expect(client.updateAiEnginePrefs({ busqueda: "antigravity" })).resolves.toEqual({ busqueda: "antigravity", mensaje: "claude" });
    const [url, init] = lastCall();
    expect(url).toBe("http://api.test/api/me/ai-engines");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ busqueda: "antigravity" });
  });

  it("un 400 de validación llega como ApiError", async () => {
    fetchMock.mockResolvedValueOnce(respond(400, { message: ["busqueda must be one of the following values"] }));
    await expect(createApi(async () => "t").updateAiEnginePrefs({ busqueda: "auto" })).rejects.toBeInstanceOf(ApiError);
  });
});
