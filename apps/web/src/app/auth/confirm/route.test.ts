/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";

const mockVerifyOtp = jest.fn();
const mockExchange = jest.fn();
jest.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: async () => ({ auth: { verifyOtp: mockVerifyOtp, exchangeCodeForSession: mockExchange } }),
}));

import { GET } from "./route";

const req = (qs: string) => new NextRequest(`https://crm.test/auth/confirm${qs}`);
const loc = (r: Response) => new URL(r.headers.get("location")!);

beforeEach(() => {
  mockVerifyOtp.mockReset().mockResolvedValue({ data: {}, error: null });
  mockExchange.mockReset().mockResolvedValue({ data: {}, error: null });
});

describe("GET /auth/confirm", () => {
  it("token_hash de recuperación → verifica y lleva a crear la contraseña nueva", async () => {
    const r = await GET(req("?token_hash=abc&type=recovery"));
    expect(mockVerifyOtp).toHaveBeenCalledWith({ token_hash: "abc", type: "recovery" });
    expect(loc(r).pathname + loc(r).search).toBe("/cuenta/clave?recuperar=1");
  });

  it("code (enlace por defecto) → intercambia la sesión y respeta next interno", async () => {
    const r = await GET(req(`?code=xyz&next=${encodeURIComponent("/cuenta/clave?recuperar=1")}`));
    expect(mockExchange).toHaveBeenCalledWith("xyz");
    expect(loc(r).pathname + loc(r).search).toBe("/cuenta/clave?recuperar=1");
  });

  it("next externo se ignora", async () => {
    const r = await GET(req("?code=xyz&next=https%3A%2F%2Fmalo.com"));
    expect(loc(r).origin).toBe("https://crm.test");
    expect(loc(r).pathname).toBe("/cuenta/clave");
  });

  it.each([
    ["sin parámetros", ""],
    ["tipo desconocido", "?token_hash=abc&type=otro"],
  ])("%s → /login?enlace=invalido", async (_n, qs) => {
    const r = await GET(req(qs));
    expect(loc(r).pathname + loc(r).search).toBe("/login?enlace=invalido");
  });

  it("enlace vencido → /login?enlace=invalido", async () => {
    mockVerifyOtp.mockResolvedValue({ data: {}, error: { message: "Token has expired or is invalid" } });
    const r = await GET(req("?token_hash=abc&type=recovery"));
    expect(loc(r).search).toBe("?enlace=invalido");
  });
});
