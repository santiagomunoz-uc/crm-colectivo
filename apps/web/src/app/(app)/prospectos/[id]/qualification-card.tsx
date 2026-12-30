"use client";

import { useState } from "react";
import { ExternalLink, Loader2, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConflictBanner, OutreachRuleNote, QualificationChecks, ReadyBadge } from "@/components/crm/qualification";
import { mutate } from "@/hooks/use-api";
import { api } from "@/lib/api";
import { ensureUrl } from "@/lib/format";
import { qualificationOf, verifiedText } from "@/lib/prospecting";
import type { AccountDetail } from "@/lib/types";

/** Calificación (6 chequeos), conflicto, regla del país, enlace de origen y verificación de proyectos abiertos. */
export function QualificationCard({ account, onChanged }: { account: AccountDetail; onChanged: () => void }) {
  const q = qualificationOf(account);
  const [busy, setBusy] = useState(false);
  const sourceUrl = ensureUrl(account.source_url);

  async function verify() {
    setBusy(true);
    const ok = await mutate(() => api.verifyAccount(account.id), "Proyecto verificado: sigue abierto");
    setBusy(false);
    if (ok) onChanged();
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Calificación</CardTitle>
        <CardAction>
          <span className="text-sm font-semibold tabular-nums text-navy">
            {q.score}/6<span className="sr-only"> chequeos cumplidos</span>
          </span>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {account.conflict && <ConflictBanner note={account.conflict_note} />}
        <ReadyBadge qualification={q} />
        <QualificationChecks qualification={q} />
        <OutreachRuleNote country={account.country} />
        {sourceUrl && (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-text underline underline-offset-2 pointer-coarse:min-h-11"
          >
            Ver registro de origen{account.source ? ` (${account.source})` : ""} <ExternalLink className="size-3" aria-hidden />
            <span className="sr-only">(pestaña nueva)</span>
          </a>
        )}
        {account.kind === "proyecto_abierto" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
            <p className="text-xs text-muted-foreground">{verifiedText(account.verified_at)}</p>
            <Button size="xs" variant="outline" onClick={verify} disabled={busy} aria-busy={busy || undefined}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCcw aria-hidden />} Sigue abierto
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
