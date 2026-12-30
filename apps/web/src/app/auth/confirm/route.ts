import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { safeInternalPath } from "@/lib/safe-path";

const OTP_TYPES: EmailOtpType[] = ["recovery", "invite", "magiclink", "signup", "email", "email_change"];

/**
 * Regreso desde el correo de Supabase (recuperar contraseña).
 * Acepta las dos formas del enlace:
 *  - `?token_hash=…&type=recovery` (plantilla de correo propia; funciona en cualquier navegador)
 *  - `?code=…` (enlace por defecto de Supabase; solo en el navegador donde se pidió)
 * Con la sesión creada, lleva a elegir la contraseña nueva.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const next = safeInternalPath(searchParams.get("next"), "/cuenta/clave?recuperar=1");

  const fail = () => NextResponse.redirect(new URL("/login?enlace=invalido", origin));

  try {
    const supabase = await getSupabaseServerClient();
    if (tokenHash && type && OTP_TYPES.includes(type)) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) return fail();
    } else if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) return fail();
    } else {
      return fail();
    }
  } catch {
    return fail();
  }
  return NextResponse.redirect(new URL(next, origin));
}
