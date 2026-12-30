"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { CircleCheck, FileUp, Loader2, ScanSearch, Undo2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/crm/confirm-button";
import { Field, SelectField } from "@/components/crm/field";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/crm/states";
import { mutate, useApi, type ApiState } from "@/hooks/use-api";
import { useMembers, useServiceLines } from "@/hooks/use-catalogs";
import { api } from "@/lib/api";
import { IMPORT_FIELDS, autoMap, parseTable, rowsToAccountInputs, type ColumnMapping, type ImportField } from "@/lib/csv";
import { formatDateTime } from "@/lib/format";
import { MAX_IMPORT_ROWS, PROSPECT_SOURCES } from "@/lib/prospecting";
import type { Batch, BatchUndoResult, ImportResponse } from "@/lib/types";
import { ImportReviewTable, countResults, countsText, useBatchesChanged } from "./import-review";

const ACCEPT = ".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain";
const FIELD_OPTIONS = IMPORT_FIELDS.map((f) => ({ value: f.key, label: f.key === "name" ? `${f.label} *` : f.label }));

export { translateError } from "./import-review";

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("No se pudo leer el archivo"));
    reader.readAsText(file, "utf-8");
  });
}

export function ImportarTab() {
  const { members } = useMembers();
  const { lines } = useServiceLines();
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>([]);
  const [mappedFor, setMappedFor] = useState<string>("");
  const [review, setReview] = useState<{ key: string; res: ImportResponse } | null>(null);
  const [busy, setBusy] = useState<"review" | "commit" | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [done, setDone] = useState<{ created: number; skipped: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const batches = useApi("prospecting-batches", () => api.importBatches());
  useBatchesChanged(() => void batches.reload());

  const table = useMemo(() => parseTable(text), [text]);
  const headerKey = table.headers.join("\u0001");
  // Mapeo automático cada vez que cambian los encabezados
  const auto = useMemo(() => autoMap(table.headers), [table.headers]);
  const effectiveMapping: ColumnMapping = mappedFor === headerKey ? mapping : auto;

  const tableError = !text.trim()
    ? null
    : table.headers.length === 0
      ? "No se encontraron columnas."
      : table.rows.length === 0
        ? "Solo hay encabezados: agrega al menos una fila de datos."
        : table.rows.length > MAX_IMPORT_ROWS
          ? `El archivo tiene ${table.rows.length} filas; el máximo es ${MAX_IMPORT_ROWS} por lote. Divídelo en varios archivos.`
          : null;
  const hasName = effectiveMapping.includes("name");
  const ready = !!text.trim() && !tableError && hasName;

  const rows = useMemo(
    () => (ready ? rowsToAccountInputs(table, effectiveMapping, { members, lines }) : []),
    [ready, table, effectiveMapping, members, lines],
  );
  const requestKey = JSON.stringify([source, rows]);
  const current = review && review.key === requestKey ? review.res : null;
  const counts = useMemo(() => countResults(current?.rows), [current]);

  function setColumn(col: number, field: ImportField | "") {
    const next = [...effectiveMapping];
    // un campo por columna: si ya estaba en otra, esa pasa a "Ignorar"
    if (field) next.forEach((f, i) => f === field && i !== col && (next[i] = ""));
    next[col] = field;
    setMapping(next);
    setMappedFor(headerKey);
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setFileError(null);
    if (!file) return;
    if (!/\.(csv|tsv|txt)$/i.test(file.name)) {
      setFileError("Usa un archivo .csv, .tsv o .txt (en Excel: Guardar como → CSV UTF-8).");
      return;
    }
    try {
      setText(await readFile(file));
      setFileName(file.name);
      setDone(null);
    } catch {
      setFileError("No se pudo leer el archivo. Prueba copiando y pegando la tabla.");
    }
  }

  function requireSource() {
    if (!source) {
      setSourceError("Elige de dónde salen estos prospectos.");
      return false;
    }
    return true;
  }

  async function doReview() {
    if (!requireSource() || !ready) return;
    setBusy("review");
    const res = await mutate(() => api.importProspects({ source, file_name: fileName.trim() || undefined, dry_run: true, rows }));
    setBusy(null);
    if (res) setReview({ key: requestKey, res });
  }

  async function doCommit() {
    if (!requireSource() || !current) return;
    setBusy("commit");
    const res = await mutate(() => api.importProspects({ source, file_name: fileName.trim() || undefined, dry_run: false, rows }));
    setBusy(null);
    if (!res) return;
    toast.success(`${res.created} prospecto${res.created === 1 ? "" : "s"} creado${res.created === 1 ? "" : "s"} · ${res.skipped} omitido${res.skipped === 1 ? "" : "s"}`);
    setDone({ created: res.created, skipped: res.skipped });
    setText("");
    setFileName("");
    setReview(null);
    if (fileRef.current) fileRef.current.value = "";
    void batches.reload();
  }

  return (
    <div className="space-y-3">
      <Card size="sm">
        <CardHeader>
          <CardTitle>1. Datos</CardTitle>
          <CardDescription>
            Pega la tabla copiada de Excel, Sheets o una exportación (SECOP II, TED, USAspending…) con encabezados en la primera fila, o sube
            el archivo. Máximo {MAX_IMPORT_ROWS} filas por lote.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Tabla (CSV o TSV)" htmlFor="import-text" className="md:col-span-2" error={tableError}>
            <Textarea
              id="import-text"
              rows={6}
              className="max-h-72 font-mono text-xs md:text-xs"
              placeholder={"Nombre;País;Sitio web;Correo\nMetalmecánica Andina SAS;Colombia;andina.co;compras@andina.co"}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setDone(null);
              }}
            />
          </Field>
          <Field label="O sube un archivo (.csv, .tsv, .txt)" htmlFor="import-file" error={fileError}>
            <Input id="import-file" ref={fileRef} type="file" accept={ACCEPT} onChange={onFile} className="cursor-pointer" />
          </Field>
          <Field label="Nombre del archivo o lote" htmlFor="import-file-name" hint="Para reconocerlo en «Lotes recientes».">
            <Input id="import-file-name" value={fileName} onChange={(e) => setFileName(e.target.value)} />
          </Field>
          <Field label="Fuente *" error={sourceError}>
            <SelectField
              value={source}
              onChange={(v) => {
                setSource(v);
                if (v) setSourceError(null);
              }}
              placeholder="Elige la fuente"
              options={PROSPECT_SOURCES}
            />
          </Field>
          {text.trim() && !tableError && (
            <p className="self-end text-xs text-muted-foreground" role="status">
              {table.rows.length} fila{table.rows.length === 1 ? "" : "s"} · {table.headers.length} columnas · separador{" "}
              {table.delimiter === "\t" ? "tabulación" : table.delimiter === ";" ? "punto y coma" : "coma"}
            </p>
          )}
        </CardContent>
      </Card>

      {text.trim() && !tableError && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>2. Columnas</CardTitle>
            <CardDescription>Revisa a qué dato corresponde cada columna. Lo que no sirva, déjalo en «Ignorar».</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {!hasName && (
              <p role="alert" className="text-xs font-medium text-destructive">
                Asigna una columna a «Nombre»: es obligatorio.
              </p>
            )}
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Columna del archivo</TableHead>
                    <TableHead>Ejemplo</TableHead>
                    <TableHead className="w-60">Dato en el CRM</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {table.headers.map((h, i) => (
                    <TableRow key={`${i}-${h}`}>
                      <TableCell className="font-medium">{h || `Columna ${i + 1}`}</TableCell>
                      <TableCell className="max-w-[16rem] truncate text-xs text-muted-foreground">{table.rows[0]?.[i] || "—"}</TableCell>
                      <TableCell>
                        <SelectField
                          aria-label={`Dato para la columna ${h || i + 1}`}
                          value={effectiveMapping[i] ?? ""}
                          onChange={(v) => setColumn(i, v as ImportField | "")}
                          placeholder="Ignorar"
                          options={FIELD_OPTIONS}
                          size="sm"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" onClick={doReview} disabled={busy !== null || !hasName} aria-busy={busy === "review" || undefined}>
                {busy === "review" ? <Loader2 className="animate-spin" aria-hidden /> : <ScanSearch aria-hidden />} Revisar
              </Button>
              <span className="text-xs text-muted-foreground">Revisar no guarda nada: marca nuevos, duplicados e inválidos.</span>
            </div>
          </CardContent>
        </Card>
      )}

      {current && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>3. Revisión</CardTitle>
            <CardDescription role="status">{countsText(counts)}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <ImportReviewTable rows={current.rows} nameOf={(i) => rows[i]?.name} />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">4.</span>
              <Button
                type="button"
                onClick={doCommit}
                disabled={busy !== null || counts.nuevo === 0}
                aria-busy={busy === "commit" || undefined}
                className="bg-brand-strong text-white hover:bg-brand-strong-hover"
              >
                {busy === "commit" ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />} Importar {counts.nuevo} nuevo
                {counts.nuevo === 1 ? "" : "s"}
              </Button>
              <span className="text-xs text-muted-foreground">
                Los duplicados e inválidos no se crean. Entran en «En frío» con la fuente del lote.
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {done && (
        <p role="status" className="flex items-center gap-1.5 text-sm">
          <CircleCheck className="size-4 text-green-700" aria-hidden />
          Importados {done.created}, omitidos {done.skipped}.{" "}
          <Link href="/prospectos?status=frio" className="font-medium text-brand-text underline underline-offset-2">
            Ver prospectos en frío
          </Link>
        </p>
      )}

      <BatchesCard state={batches} />
    </div>
  );
}

function BatchesCard({ state }: { state: ApiState<Batch[]> }) {
  const { data, loading, error, reload } = state;
  const [undo, setUndo] = useState<Batch | null>(null);
  const [last, setLast] = useState<{ label: string; res: BatchUndoResult } | null>(null);

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          <FileUp className="size-4" aria-hidden /> Lotes recientes
        </CardTitle>
        <CardDescription>Si un lote salió mal, deshazlo: solo se borran las cuentas que nadie ha trabajado.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <p role="status" className="text-sm empty:hidden">
          {last &&
            `Lote “${last.label}” deshecho: ${last.res.deleted} borrada${last.res.deleted === 1 ? "" : "s"}, ${last.res.kept} conservada${
              last.res.kept === 1 ? "" : "s"
            }${last.res.kept > 0 ? " (ya tenían trabajo)" : ""}.`}
        </p>
        {error && !data ? (
          <ErrorState onRetry={reload} />
        ) : loading && !data ? (
          <ListSkeleton rows={3} />
        ) : !data || data.length === 0 ? (
          <EmptyState title="Todavía no hay lotes" description="Los lotes importados aparecen aquí." />
        ) : (
          <ul className="divide-y">
            {data.map((b) => {
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {b.source}
                      {b.file_name ? ` · ${b.file_name}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(b.created_at)} · {b.created_by ? b.created_by.code : "—"} · {b.row_count} creadas · {b.remaining} siguen
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="destructive"
                    disabled={b.remaining === 0}
                    onClick={() => setUndo(b)}
                    aria-label={`Deshacer lote ${b.source}${b.file_name ? ` ${b.file_name}` : ""}`}
                  >
                    <Undo2 aria-hidden /> Deshacer
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
      <ConfirmDialog
        open={undo !== null}
        onOpenChange={(o) => !o && setUndo(null)}
        title="¿Deshacer este lote?"
        description={
          undo
            ? `Se borrarán las cuentas de “${undo.file_name || undo.source}” que siguen «En frío» y sin actividades. Las que ya se contactaron o tienen actividad se conservan.`
            : undefined
        }
        confirmLabel="Deshacer lote"
        onConfirm={async () => {
          if (!undo) return;
          const { id } = undo;
          const label = undo.file_name || undo.source;
          const res = await mutate(() => api.undoBatch(id));
          if (res) {
            toast.success(`Lote deshecho: ${res.deleted} borradas, ${res.kept} conservadas`);
            setLast({ label, res });
            void reload();
          }
        }}
      />
    </Card>
  );
}
