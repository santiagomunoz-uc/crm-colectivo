"use client";

import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/crm/states";
import { useUrlState } from "../url-state";
import { AgregarTab } from "./agregar-tab";
import { BuscarTab } from "./buscar-tab";
import { FuentesTab } from "./fuentes-tab";
import { ImportarTab } from "./importar-tab";
import { ResumenTab } from "./resumen-tab";
import { parseProspeccionTab, serializeProspeccionTab, type ProspeccionTab } from "./params";

export default function ProspeccionPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Prospeccion />
    </Suspense>
  );
}

function Prospeccion() {
  const [tab, setTab] = useUrlState(parseProspeccionTab, serializeProspeccionTab);
  return (
    <>
      <PageHeader title="Prospección" description="Obtención de leads fríos: lista de 50 prospectos listos, 12–13 por persona." />
      <Tabs value={tab} onValueChange={(v) => setTab(v as ProspeccionTab)}>
        <div className="-mx-3 overflow-x-auto px-3 sm:mx-0 sm:px-0">
          <TabsList aria-label="Secciones de prospección">
            <TabsTrigger value="resumen" className="px-3">Resumen</TabsTrigger>
            <TabsTrigger value="buscar" className="px-3">Buscar</TabsTrigger>
            <TabsTrigger value="agregar" className="px-3">Agregar</TabsTrigger>
            <TabsTrigger value="importar" className="px-3">Importar</TabsTrigger>
            <TabsTrigger value="fuentes" className="px-3">Fuentes</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="resumen" className="pt-2">
          <ResumenTab />
        </TabsContent>
        {/* Buscar, Agregar e Importar quedan montadas: no se pierde lo escrito, pegado o encontrado (cada búsqueda gasta cupo). */}
        <TabsContent value="buscar" keepMounted className="pt-2">
          <BuscarTab active={tab === "buscar"} />
        </TabsContent>
        <TabsContent value="agregar" keepMounted className="pt-2">
          <AgregarTab />
        </TabsContent>
        <TabsContent value="importar" keepMounted className="pt-2">
          <ImportarTab />
        </TabsContent>
        <TabsContent value="fuentes" className="pt-2">
          <FuentesTab />
        </TabsContent>
      </Tabs>
    </>
  );
}
