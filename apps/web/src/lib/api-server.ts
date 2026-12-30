import "server-only";

import { createApi } from "./api";
import { getSupabaseServerClient } from "./supabase/server";

/** Cliente de la API para Server Components / Route Handlers (token desde las cookies de sesión). */
export async function createServerApi() {
  const supabase = await getSupabaseServerClient();
  return createApi(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  });
}
