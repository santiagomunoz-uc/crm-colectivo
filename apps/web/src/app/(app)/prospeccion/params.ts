export const PROSPECCION_TABS = ["resumen", "buscar", "agregar", "importar", "fuentes"] as const;
export type ProspeccionTab = (typeof PROSPECCION_TABS)[number];

/** URL → pestaña (`?tab=`); valor desconocido → resumen. */
export const parseProspeccionTab = (sp: URLSearchParams): ProspeccionTab => {
  const t = sp.get("tab");
  return (PROSPECCION_TABS as readonly string[]).includes(t ?? "") ? (t as ProspeccionTab) : "resumen";
};
/** Pestaña → URL (resumen no escribe parámetro). */
export const serializeProspeccionTab = (t: ProspeccionTab) => new URLSearchParams(t === "resumen" ? {} : { tab: t });
