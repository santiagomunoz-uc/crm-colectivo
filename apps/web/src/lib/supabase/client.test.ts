const mockCreateBrowserClient = jest.fn(() => ({ auth: {} }));
jest.mock("@supabase/ssr", () => ({ createBrowserClient: (...a: unknown[]) => mockCreateBrowserClient(...(a as [])) }));

import { getSupabaseBrowserClient } from "./client";
import { hasSupabaseEnv } from "./env";

describe("cliente de Supabase del navegador", () => {
  it("se crea una sola vez con URL y anon key públicas", () => {
    const a = getSupabaseBrowserClient();
    const b = getSupabaseBrowserClient();
    expect(a).toBe(b);
    expect(mockCreateBrowserClient).toHaveBeenCalledTimes(1);
    expect(mockCreateBrowserClient).toHaveBeenCalledWith("http://supabase.test", "anon-test-key");
  });
  it("hasSupabaseEnv", () => {
    expect(hasSupabaseEnv()).toBe(true);
  });
});
