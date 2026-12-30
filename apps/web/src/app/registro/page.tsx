"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { API_URL } from "@/lib/api";
import { fillColorFor } from "@/lib/labels";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type Invite = { code: string; full_name: string; role: string; color: string; used: boolean };

async function readJson(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = (body as { message?: unknown }).message;
    throw new Error(Array.isArray(m) ? m.join(" · ") : typeof m === "string" ? m : `Error ${res.status}`);
  }
  return body;
}

function Registro() {
  const token = useSearchParams().get("t") ?? "";
  const [invite, setInvite] = useState<Invite | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field: "password" | "confirm"; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!token) {
      setLoadError("Este enlace no es válido.");
      return;
    }
    fetch(`${API_URL}/api/registro?t=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(readJson)
      .then(setInvite)
      .catch((e: Error) => setLoadError(e.message));
  }, [token]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldError(null);
    if (password.length < 10) {
      setFieldError({ field: "password", message: "Usa al menos 10 caracteres." });
      passwordRef.current?.focus();
      return;
    }
    if (password !== confirm) {
      setFieldError({ field: "confirm", message: "Las contraseñas no coinciden." });
      confirmRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      await fetch(`${API_URL}/api/registro`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, email: email.trim(), password }),
      }).then(readJson);
      const { error } = await getSupabaseBrowserClient().auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error("Usuario creado. Entra desde la página de inicio de sesión.");
      window.location.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-navy p-4">
      <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
        {loadError ? (
          <div className="space-y-3 text-center">
            <p role="alert" className="font-medium text-destructive">{loadError}</p>
            <a href="/login" className="text-sm text-brand-text underline underline-offset-2 hover:text-navy">Ir a iniciar sesión</a>
          </div>
        ) : !invite ? (
          <p role="status" className="flex items-center justify-center gap-2 text-sm text-slate-600">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Revisando tu enlace…
          </p>
        ) : invite.used ? (
          <div className="space-y-3 text-center">
            <p className="text-slate-700">{invite.full_name}, tu usuario ya está creado.</p>
            <a href="/login" className="text-sm text-brand-text underline underline-offset-2 hover:text-navy">Iniciar sesión</a>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="flex items-center gap-3">
              <span
                className="flex size-10 items-center justify-center rounded-full text-sm font-semibold text-white"
                style={{ backgroundColor: fillColorFor(invite.color) }}
              >
                {invite.code}
              </span>
              <div>
                <h1 className="font-semibold text-navy">Hola, {invite.full_name}</h1>
                <p className="text-xs text-slate-600">{invite.role} · crea tu usuario del CRM</p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">Tu correo</Label>
              <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Contraseña (mínimo 10 caracteres)</Label>
              <PasswordInput
                ref={passwordRef}
                id="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                aria-invalid={fieldError?.field === "password" || undefined}
                aria-describedby={fieldError?.field === "password" ? "password-error" : undefined}
              />
              {fieldError?.field === "password" && (
                <p id="password-error" role="alert" className="text-sm text-destructive">
                  {fieldError.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm">Repítela</Label>
              <PasswordInput
                ref={confirmRef}
                id="confirm"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
                aria-invalid={fieldError?.field === "confirm" || undefined}
                aria-describedby={fieldError?.field === "confirm" ? "confirm-error" : undefined}
              />
              {fieldError?.field === "confirm" && (
                <p id="confirm-error" role="alert" className="text-sm text-destructive">
                  {fieldError.message}
                </p>
              )}
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full bg-brand-strong text-white hover:bg-brand-strong-hover" disabled={loading}>
              {loading && <Loader2 className="size-4 animate-spin" aria-hidden />} Crear mi usuario
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}

export default function RegistroPage() {
  return (
    <Suspense>
      <Registro />
    </Suspense>
  );
}
