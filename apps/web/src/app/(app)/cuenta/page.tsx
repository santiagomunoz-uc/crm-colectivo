"use client";

import Link from "next/link";
import { KeyRound } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AiEnginePrefsCard } from "@/components/crm/ai-engine-prefs";
import { PageHeader } from "@/components/crm/states";

/** Mi cuenta: preferencias del integrante (motor de IA) y acceso a cambiar la contraseña. */
export default function CuentaPage() {
  return (
    <>
      <PageHeader title="Mi cuenta" description="Preferencias personales: solo te afectan a ti" />
      <div className="space-y-3">
        <AiEnginePrefsCard />
        <Card size="sm" className="max-w-2xl">
          <CardHeader>
            <CardTitle>Contraseña</CardTitle>
            <CardDescription>Cámbiala cuando quieras; la anterior deja de funcionar al guardar la nueva.</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/cuenta/clave" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-text underline underline-offset-2">
              <KeyRound className="size-4" aria-hidden /> Cambiar contraseña
            </Link>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
