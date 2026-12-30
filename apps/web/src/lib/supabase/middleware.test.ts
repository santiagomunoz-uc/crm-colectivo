/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";

type CookieAdapter = {
  getAll: () => { name: string; value: string }[];
  setAll: (c: { name: string; value: string; options?: Record<string, unknown> }[]) => void;
};

let mockUser: { id: string } | null = null;
let mockGetUserError = false;
let mockRefreshCookies: { name: string; value: string }[] = [];
const mockCreateServerClient = jest.fn((url: string, key: string, opts: { cookies: CookieAdapter }) => ({
  auth: {
    getUser: async () => {
      if (mockGetUserError) throw new Error("red caída");
      // Simula que Supabase refresca la sesión y escribe cookies nuevas
      if (mockRefreshCookies.length) opts.cookies.setAll(mockRefreshCookies);
      return { data: { user: mockUser }, error: null };
    },
  },
}));
jest.mock("@supabase/ssr", () => ({
  createServerClient: (...args: Parameters<typeof mockCreateServerClient>) => mockCreateServerClient(...args),
}));

import { updateSession } from "./middleware";
import { config } from "@/middleware";

const req = (path: string) => new NextRequest(new URL(path, "http://localhost:3000"));
const location = (res: Response) => {
  const l = res.headers.get("location");
  return l ? new URL(l) : null;
};

beforeEach(() => {
  mockUser = null;
  mockGetUserError = false;
  mockRefreshCookies = [];
  mockCreateServerClient.mockClear();
});

describe("updateSession (middleware)", () => {
  it("usa URL y anon key públicas para el cliente de servidor", async () => {
    await updateSession(req("/login"));
    expect(mockCreateServerClient).toHaveBeenCalledWith("http://supabase.test", "anon-test-key", expect.any(Object));
  });

  it.each(["/prospectos", "/proyectos/p-1", "/equipo", "/plantillas", "/cuenta/clave"])(
    "sin sesión, %s redirige a /login con next",
    async (path) => {
      const res = await updateSession(req(path));
      expect(res.status).toBe(307);
      const to = location(res)!;
      expect(to.pathname).toBe("/login");
      expect(to.searchParams.get("next")).toBe(path);
    },
  );

  it("conserva la query en next", async () => {
    const to = location(await updateSession(req("/prospectos?status=frio&due=true")))!;
    expect(to.searchParams.get("next")).toBe("/prospectos?status=frio&due=true");
    expect([...to.searchParams.keys()]).toEqual(["next"]);
  });

  it("sin sesión en / redirige a /login sin next", async () => {
    const to = location(await updateSession(req("/")))!;
    expect(to.pathname).toBe("/login");
    expect(to.search).toBe("");
  });

  it.each(["/login", "/login?next=%2Fequipo", "/registro?t=abc", "/registro/x", "/auth/confirm?token_hash=x&type=recovery"])("%s es pública sin sesión", async (path) => {
    const res = await updateSession(req(path));
    expect(location(res)).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("rutas que solo empiezan parecido (/loginx, /registros) no son públicas", async () => {
    expect(location(await updateSession(req("/loginx")))!.pathname).toBe("/login");
    expect(location(await updateSession(req("/registros")))!.pathname).toBe("/login");
  });

  it("con sesión, /login lleva a / (sin query)", async () => {
    mockUser = { id: "u-1" };
    const to = location(await updateSession(req("/login?next=%2Fequipo")))!;
    expect(to.pathname).toBe("/");
    expect(to.search).toBe("");
  });

  it("con sesión, rutas privadas y /registro pasan", async () => {
    mockUser = { id: "u-1" };
    for (const p of ["/", "/prospectos", "/registro?t=abc"]) {
      const res = await updateSession(req(p));
      expect(location(res)).toBeNull();
    }
  });

  it("si getUser lanza, se trata como sin sesión", async () => {
    mockGetUserError = true;
    expect(location(await updateSession(req("/equipo")))!.pathname).toBe("/login");
  });

  it("las cookies refrescadas por Supabase se copian a la respuesta y a la redirección", async () => {
    mockRefreshCookies = [{ name: "sb-test-auth-token", value: "nuevo" }];
    mockUser = { id: "u-1" };
    const pass = await updateSession(req("/prospectos"));
    expect(pass.cookies.get("sb-test-auth-token")?.value).toBe("nuevo");
    const redirect = await updateSession(req("/login"));
    expect(location(redirect)!.pathname).toBe("/");
    expect(redirect.cookies.get("sb-test-auth-token")?.value).toBe("nuevo");
  });

  it("sin variables de Supabase todo lo privado va a /login y no crea cliente", async () => {
    const saved = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "";
    try {
      await jest.isolateModulesAsync(async () => {
        const { updateSession: isolated } = await import("./middleware");
        mockCreateServerClient.mockClear();
        expect(location(await isolated(req("/equipo")))!.pathname).toBe("/login");
        expect(location(await isolated(req("/login")))).toBeNull();
        expect(mockCreateServerClient).not.toHaveBeenCalled();
      });
    } finally {
      process.env.NEXT_PUBLIC_SUPABASE_URL = saved;
    }
  });
});

describe("matcher de src/middleware.ts", () => {
  const re = new RegExp(`^${config.matcher[0]}$`);
  it.each(["/", "/prospectos", "/login", "/registro", "/proyectos/abc"])("aplica a %s", (p) => expect(re.test(p)).toBe(true));
  it.each(["/_next/static/chunk.js", "/_next/image", "/favicon.ico", "/logo.svg", "/foto.png"])("no aplica a %s", (p) =>
    expect(re.test(p)).toBe(false),
  );
});
