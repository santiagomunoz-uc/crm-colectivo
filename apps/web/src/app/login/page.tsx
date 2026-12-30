import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";
import { hasSupabaseEnv } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Iniciar sesión" };

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-navy p-4">
      <div className="w-full max-w-sm rounded-xl bg-card p-6 shadow-xl">
        <div className="mb-6 flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-md bg-brand text-sm font-bold text-navy" aria-hidden>CI</span>
          <div className="leading-tight">
            <h1 className="text-base font-semibold text-navy">Colectivo de Ingeniería Aplicada</h1>
            <p className="text-xs text-muted-foreground">CRM interno · solo integrantes</p>
          </div>
        </div>
        {!hasSupabaseEnv() && (
          <p className="mb-4 rounded-md bg-amber-50 p-2 text-xs text-amber-800">
            Faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY en el entorno.
          </p>
        )}
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
