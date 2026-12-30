"use client";

// Piezas compartidas por Importar y Buscar: revisión de `POST /api/prospecting/import` (dry_run) y aviso de lotes nuevos.
import { useEffect, useRef } from "react";
import { CircleCheck, Copy, XCircle } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DuplicateItem } from "@/components/crm/qualification";
import { IMPORT_FIELD_LABEL } from "@/lib/csv";
import { DUPLICATE_REASON_LABEL, IMPORT_RESULT_LABEL } from "@/lib/prospecting";
import type { ImportResultKind, ImportRowResult } from "@/lib/types";
import { cn } from "@/lib/utils";

/** "name: es obligatorio" → "Nombre: es obligatorio" (claves de campo de la API a etiquetas). */
export function translateError(msg: string): string {
  const m = /^([a-z_]+):\s*(.*)$/.exec(msg);
  if (!m) return msg;
  const key = m[1] === "service_line_id" ? "service_line" : m[1] === "owner_id" ? "owner" : m[1];
  const label = (IMPORT_FIELD_LABEL as Record<string, string>)[key];
  return label ? `${label.replace(/ \(.*\)$/, "")}: ${m[2]}` : msg;
}

const RESULT_STYLE: Record<ImportResultKind, { cls: string; icon: typeof CircleCheck }> = {
  nuevo: { cls: "bg-green-100 text-green-800", icon: CircleCheck },
  duplicado: { cls: "bg-amber-100 text-amber-900", icon: Copy },
  invalido: { cls: "bg-red-100 text-red-800", icon: XCircle },
};

export function ResultBadge({ result }: { result: ImportResultKind }) {
  const { cls, icon: Icon } = RESULT_STYLE[result];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold", cls)}>
      <Icon className="size-3.5" aria-hidden />
      {IMPORT_RESULT_LABEL[result]}
    </span>
  );
}

export function countResults(rows: ImportRowResult[] | undefined): Record<ImportResultKind, number> {
  const c: Record<ImportResultKind, number> = { nuevo: 0, duplicado: 0, invalido: 0 };
  rows?.forEach((r) => c[r.result]++);
  return c;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "1 nuevo · 1 duplicado · 1 inválido" */
export function countsText(c: Record<ImportResultKind, number>): string {
  return `${plural(c.nuevo, "nuevo")} · ${plural(c.duplicado, "duplicado")} · ${plural(c.invalido, "inválido")}`;
}

/** Tabla de la revisión: fila, nombre, resultado y detalle (duplicado con enlace o errores traducidos). */
export function ImportReviewTable({ rows, nameOf }: { rows: ImportRowResult[]; nameOf: (index: number) => string | undefined }) {
  return (
    <div className="max-h-[28rem] overflow-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-14">Fila</TableHead>
            <TableHead>Nombre</TableHead>
            <TableHead>Resultado</TableHead>
            <TableHead>Detalle</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.index}>
              <TableCell className="text-xs tabular-nums text-muted-foreground">{r.index + 1}</TableCell>
              <TableCell className="max-w-[16rem] truncate font-medium">{nameOf(r.index) || "—"}</TableCell>
              <TableCell>
                <ResultBadge result={r.result} />
              </TableCell>
              <TableCell className="text-xs">
                {r.duplicate?.id ? (
                  <DuplicateItem dup={{ ...r.duplicate, id: r.duplicate.id }} />
                ) : r.duplicate || r.result === "duplicado" ? (
                  <span>
                    {r.duplicate?.index != null ? `Repetida en la fila ${r.duplicate.index + 1}` : "Repetida dentro del mismo archivo"}
                    {r.duplicate ? ` · ${DUPLICATE_REASON_LABEL[r.duplicate.reason]}` : ""}
                  </span>
                ) : null}
                {r.errors.length > 0 && <span className="block text-destructive">{r.errors.map(translateError).join(" · ")}</span>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

// Aviso entre pestañas (montadas a la vez): un lote creado en Buscar refresca «Lotes recientes» de Importar.
const BATCHES_CHANGED = "crm:prospecting-batches-changed";

export function notifyBatchesChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(BATCHES_CHANGED));
}

export function useBatchesChanged(onChange: () => void) {
  const ref = useRef(onChange);
  ref.current = onChange;
  useEffect(() => {
    const handler = () => ref.current();
    window.addEventListener(BATCHES_CHANGED, handler);
    return () => window.removeEventListener(BATCHES_CHANGED, handler);
  }, []);
}
