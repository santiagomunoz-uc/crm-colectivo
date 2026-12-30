"use client";

import { useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

function safeNext(next: string | null): string {
  // Solo rutas internas para evitar redirecciones abiertas
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin) return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(
    params.get("denied")
      ? "Ese usuario no está registrado como integrante del colectivo."
      : params.get("enlace")
        ? "El enlace para recuperar la contraseña no es válido o ya venció. Pide uno nuevo."
        : null,
  );
  const [mode, setMode] = useState<"login" | "recuperar">(params.get("enlace") ? "recuperar" : "login");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { error } = await getSupabaseBrowserClient().auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        setError(
          error.message === "Invalid login credentials" ? "Correo o contraseña incorrectos." : `No se pudo iniciar sesión: ${error.message}`,
        );
        emailRef.current?.focus();
        return;
      }
      router.replace(safeNext(params.get("next")));
      router.refresh();
    } catch {
      setError("No se pudo conectar con el servicio de autenticación.");
    } finally {
      setLoading(false);
    }
  }

  async function onRecover(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const addr = email.trim();
    if (!addr) {
      setError("Escribe el correo con el que te registraste.");
      emailRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      const redirectTo = `${window.location.origin}/auth/confirm?next=${encodeURIComponent("/cuenta/clave?recuperar=1")}`;
      const { error } = await getSupabaseBrowserClient().auth.resetPasswordForEmail(addr, { redirectTo });
      if (error) {
        const tooMany = error.status === 429 || /rate limit|too many/i.test(error.message);
        setError(
          tooMany
            ? "Se pidieron demasiados correos seguidos. Espera unos minutos y vuelve a intentarlo."
            : `No se pudo enviar el correo: ${error.message}`,
        );
        return;
      }
      setSentTo(addr);
    } catch {
      setError("No se pudo conectar con el servicio de autenticación.");
    } finally {
      setLoading(false);
    }
  }

  function switchMode(next: "login" | "recuperar") {
    setMode(next);
    setError(null);
    setSentTo(null);
    setTimeout(() => emailRef.current?.focus(), 0);
  }

  if (mode === "recuperar") {
    return (
      <form onSubmit={onRecover} className="flex flex-col gap-4" aria-labelledby="recover-title">
        <div>
          <h2 id="recover-title" className="text-sm font-semibold text-navy">Recuperar contraseña</h2>
          <p className="text-xs text-muted-foreground">
            Escribe el correo con el que te registraste y te enviaremos un enlace para crear una contraseña nueva.
          </p>
        </div>
        {sentTo ? (
          <div role="status" className="flex gap-2 rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
            <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              Si <strong>{sentTo}</strong> está registrado, te llegará un correo con el enlace en unos minutos. Revisa también
              la carpeta de spam. El enlace vence en 1 hora.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">Correo</Label>
              <Input
                ref={emailRef}
                id="email"
                type="email"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "login-error" : undefined}
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nombre@correo.com"
              />
            </div>
            {error && (
              <p id="login-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={loading} className="h-9 bg-brand-strong text-white hover:bg-brand-strong-hover">
              {loading && <Loader2 className="animate-spin" aria-hidden />}
              Enviar enlace
            </Button>
          </>
        )}
        <Button type="button" variant="ghost" className="h-9" onClick={() => switchMode("login")}>
          <ArrowLeft aria-hidden /> Volver a iniciar sesión
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">Correo</Label>
        <Input
          ref={emailRef}
          id="email"
          type="email"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "login-error" : undefined}
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="nombre@correo.com"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Contraseña</Label>
          <button
            type="button"
            onClick={() => switchMode("recuperar")}
            className="rounded-sm text-xs font-medium text-brand-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            ¿Olvidaste tu contraseña?
          </button>
        </div>
        <PasswordInput
          id="password"
          autoComplete="current-password"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "login-error" : undefined}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {error && (
        <p id="login-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={loading} className="h-9 bg-brand-strong text-white hover:bg-brand-strong-hover">
        {loading && <Loader2 className="animate-spin" aria-hidden />}
        Entrar
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        ¿Aún no tienes usuario? Abre el enlace de invitación personal que te enviaron.
      </p>
    </form>
  );
}
