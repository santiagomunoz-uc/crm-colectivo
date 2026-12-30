"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

/** Elegir o cambiar la contraseña. Requiere sesión (el middleware lo exige). */
export default function ClavePage() {
  const [name, setName] = useState<string>("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field: "password" | "confirm"; message: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setRecovering(new URLSearchParams(window.location.search).get("recuperar") === "1");
    getSupabaseBrowserClient()
      .auth.getUser()
      .then(({ data }) => setName((data.user?.user_metadata?.full_name as string) ?? data.user?.email ?? ""));
  }, []);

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
    const { error } = await getSupabaseBrowserClient().auth.updateUser({ password });
    setLoading(false);
    if (error) {
      return setError(
        /different from the old|same_password/i.test(error.message)
          ? "La contraseña nueva debe ser distinta de la anterior."
          : error.message,
      );
    }
    window.location.replace("/");
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-navy p-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-xl bg-white p-6 shadow-xl">
        <div>
          <h1 className="text-lg font-semibold text-navy">{recovering ? "Crea una contraseña nueva" : "Elige tu contraseña"}</h1>
          {name && (
            <p className="text-sm text-slate-600">
              Hola, {name}. {recovering ? "La anterior deja de funcionar al guardar esta." : "Con ella entrarás al CRM desde ahora."}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Contraseña nueva</Label>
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
          {loading && <Loader2 className="size-4 animate-spin" aria-hidden />} Guardar y entrar
        </Button>
      </form>
    </main>
  );
}
