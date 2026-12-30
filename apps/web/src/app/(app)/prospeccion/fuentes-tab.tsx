import { Ban, ExternalLink, Handshake } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { OUTREACH_DISCLAIMER, OUTREACH_RULES } from "@/lib/outreach-rules";

const SOURCES: { name: string; url: string; kind: string; gives: string }[] = [
  {
    name: "SECOP II",
    url: "https://www.colombiacompra.gov.co/secop-ii",
    kind: "Contratos ganados · Colombia",
    gives: "Empresas que acaban de ganar contratos públicos: proveedor, objeto, valor y entidad. Señal de compra clara.",
  },
  {
    name: "TED",
    url: "https://ted.europa.eu",
    kind: "Contratos ganados · Unión Europea",
    gives: "Adjudicaciones de licitaciones europeas con el ganador y el objeto del contrato.",
  },
  {
    name: "USAspending",
    url: "https://www.usaspending.gov",
    kind: "Contratos ganados · Estados Unidos",
    gives: "Contratos federales adjudicados: quién recibió el contrato, monto y descripción.",
  },
  {
    name: "Contracts Finder",
    url: "https://www.contractsfinder.service.gov.uk",
    kind: "Contratos ganados · Reino Unido",
    gives: "Contratos públicos del Reino Unido adjudicados, con proveedor y descripción.",
  },
  {
    name: "Workana",
    url: "https://www.workana.com",
    kind: "Proyectos abiertos",
    gives: "Clientes que publican un proyecto ahora mismo, con presupuesto y número de propuestas. Verifica que siga abierto.",
  },
  {
    name: "Freelancer.com",
    url: "https://www.freelancer.com",
    kind: "Proyectos abiertos",
    gives: "Proyectos publicados en inglés con presupuesto y pujas. Verifica que siga abierto antes de escribir.",
  },
];

export function FuentesTab() {
  return (
    <div className="space-y-3">
      <section aria-labelledby="fuentes-titulo">
        <h2 id="fuentes-titulo" className="mb-2 text-sm font-semibold text-navy">
          Dónde buscar
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {SOURCES.map((s) => (
            <Card key={s.name} size="sm">
              <CardHeader>
                <CardTitle>{s.name}</CardTitle>
                <CardDescription>{s.kind}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-sm">{s.gives}</p>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-text underline underline-offset-2 pointer-coarse:min-h-11"
                >
                  Abrir {s.name} <ExternalLink className="size-3" aria-hidden />
                  <span className="sr-only">(pestaña nueva)</span>
                </a>
              </CardContent>
            </Card>
          ))}
          <Card size="sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Handshake className="size-4 text-brand-text" aria-hidden /> Red directa
              </CardTitle>
              <CardDescription>Directorios, sitio propio y conocidos</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm">
                Talleres, flotas, transportadoras y metalmecánicas que ya conocemos. Suelen responder más rápido que un contacto en frío: anótalos con
                la fuente «Red directa».
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      <Card size="sm" className="ring-destructive/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5 text-destructive">
            <Ban className="size-4" aria-hidden /> Regla de conflicto
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <p>No se prospectan clientes del empleador de ningún integrante ni sus competidores.</p>
          <p>Las carrocerías chocan con el empleo de Juan Pablo: márcalas con «Conflicto de interés» y no se contactan.</p>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>Reglas por país antes de escribir</CardTitle>
          <CardDescription>{OUTREACH_DISCLAIMER}.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>País</TableHead>
                  <TableHead>Cómo escribir</TableHead>
                  <TableHead>Qué cuidar</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {OUTREACH_RULES.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium whitespace-normal">{r.countries}</TableCell>
                    <TableCell className="whitespace-normal">{r.how}</TableCell>
                    <TableCell className="whitespace-normal">{r.care ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
