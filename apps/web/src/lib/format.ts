import type { Numeric } from "./types";

/** Normaliza un `numeric` de Postgres (number | string | null) a number. */
export function num(value: Numeric | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function numOrNull(value: Numeric | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

const copFormatter = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
});

const usdFormatter = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });

export function formatCOP(value: Numeric | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return copFormatter.format(num(value));
}

export function formatUSD(value: Numeric | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return usdFormatter.format(num(value));
}

export function formatBudgetUSD(min: Numeric | null | undefined, max: Numeric | null | undefined): string {
  const a = numOrNull(min);
  const b = numOrNull(max);
  if (a === null && b === null) return "—";
  if (a !== null && b !== null && a !== b) return `${usdFormatter.format(a)} – ${usdFormatter.format(b)}`;
  return usdFormatter.format((a ?? b) as number);
}

export function formatNumber(value: Numeric | null | undefined): string {
  return numberFormatter.format(num(value));
}

export function formatHours(value: Numeric | null | undefined): string {
  return `${numberFormatter.format(num(value))} h`;
}

/** Convierte "YYYY-MM-DD" o ISO en Date local (las fechas `date` no se corren por zona horaria). */
export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const dateFormatter = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric" });
const shortDateFormatter = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short" });
const dateTimeFormatter = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatDate(value: string | null | undefined): string {
  const d = parseDate(value);
  return d ? dateFormatter.format(d) : "—";
}

export function formatShortDate(value: string | null | undefined): string {
  const d = parseDate(value);
  return d ? shortDateFormatter.format(d) : "—";
}

export function formatDateTime(value: string | null | undefined): string {
  const d = parseDate(value);
  return d ? dateTimeFormatter.format(d) : "—";
}

/** "hace 3 min", "hace 2 h", "hace 1 día"; null/ inválido → "nunca". */
export function timeAgo(value: string | null | undefined, now: Date = new Date()): string {
  const d = parseDate(value);
  if (!d) return "nunca";
  const seconds = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 1000));
  if (seconds < 60) return "hace menos de un minuto";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `hace ${days} ${days === 1 ? "día" : "días"}`;
}

export function endOfToday(): Date {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d;
}

export function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** "vencido" = antes de hoy; "hoy" = dentro del día de hoy. */
export function followupState(value: string | null | undefined): "vencido" | "hoy" | "futuro" | null {
  const d = parseDate(value);
  if (!d) return null;
  if (d < startOfToday()) return "vencido";
  if (d <= endOfToday()) return "hoy";
  return "futuro";
}

export function isPastDate(value: string | null | undefined): boolean {
  const d = parseDate(value);
  return !!d && d < startOfToday();
}

/** Fecha local de hoy en formato YYYY-MM-DD */
export function todayISODate(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Recorta un timestamp ISO a YYYY-MM-DD para inputs type=date */
export function toDateInput(value: string | null | undefined): string {
  if (!value) return "";
  return value.slice(0, 10);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function ensureUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/**
 * Lee un monto escrito con separadores es-CO: "1.500.000" → 1500000, "42.000" → 42000,
 * "$ 1.500.000,50" → 1500000.5. El punto siempre es separador de miles; la coma, decimal.
 * Vacío o inválido → null.
 */
export function parseMoney(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const clean = value.replace(/cop|\$|\s|\u00a0|\u202f/gi, "");
  if (!clean) return null;
  if (!/^-?[\d.]*(,\d*)?$/.test(clean) || !/\d/.test(clean)) return null;
  const n = Number(clean.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const moneyInputFormatter = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2, useGrouping: true });

/** Valor inicial de un input de dinero (texto) a partir de un `numeric`: 42000 → "42.000". */
export function moneyInput(value: Numeric | null | undefined): string {
  const n = numOrNull(value);
  return n === null ? "" : moneyInputFormatter.format(n).replace(/[\u00a0\u202f]/g, "");
}

/** Lee un decimal escrito con coma o punto ("2,5" o "2.5" → 2.5). Vacío o inválido → null. */
export function parseDecimal(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  let clean = value.trim().replace(/\s/g, "");
  if (!clean) return null;
  if (clean.includes(",") && clean.includes(".")) clean = clean.replace(/\./g, "");
  clean = clean.replace(",", ".");
  if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}
