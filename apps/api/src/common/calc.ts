/**
 * Cálculos puros del negocio. Sin dependencias de Nest ni Supabase:
 * se pueden probar con Jest y reutilizar donde sea.
 */
import { LeadStatus } from './enums';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Bogotá es UTC−5 todo el año (sin horario de verano). */
export const BOGOTA_OFFSET_MINUTES = -5 * 60;
const OFFSET_MS = BOGOTA_OFFSET_MINUTES * 60 * 1000;

// ───────────── Seguimiento en frío ─────────────

/** Días hasta el próximo seguimiento por estado; null = sin seguimiento. */
export const FOLLOWUP_DAYS: Record<LeadStatus, number | null> = {
  frio: null,
  contactado: 3,
  seguimiento_1: 4, // día 7 desde el primer contacto
  seguimiento_2: null, // si no responde, se descarta a mano
  respondio: 2,
  diagnostico: 2,
  cotizacion: 2,
  ganado: null,
  perdido: null,
  descartado: null,
};

/** Estados que, al entrar en ellos, actualizan `last_contact_at = now`. */
export const TOUCH_STATUSES: readonly LeadStatus[] = ['contactado', 'seguimiento_1', 'seguimiento_2'];

export function nextFollowupAt(status: LeadStatus, now: Date): Date | null {
  const days = FOLLOWUP_DAYS[status];
  return days == null ? null : new Date(now.getTime() + days * DAY_MS);
}

export function updatesLastContact(status: LeadStatus): boolean {
  return TOUCH_STATUSES.includes(status);
}

/** Campos a escribir en `accounts` al pasar a `status` en el instante `now`. */
export function statusChangePatch(
  status: LeadStatus,
  now: Date,
): { status: LeadStatus; next_followup_at: string | null; last_contact_at?: string } {
  const next = nextFollowupAt(status, now);
  const patch: { status: LeadStatus; next_followup_at: string | null; last_contact_at?: string } = {
    status,
    next_followup_at: next ? next.toISOString() : null,
  };
  if (updatesLastContact(status)) patch.last_contact_at = now.toISOString();
  return patch;
}

// ───────────── Fechas (zona Bogotá) ─────────────

/** Fecha local de Bogotá `YYYY-MM-DD`. */
export function bogotaDate(now: Date): string {
  return new Date(now.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** Primer milisegundo (00:00) del día de hoy en Bogotá, como instante UTC. */
export function startOfToday(now: Date): Date {
  const local = new Date(now.getTime() + OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - OFFSET_MS);
}

/** Último milisegundo del día de hoy en Bogotá, como instante UTC. */
export function endOfToday(now: Date): Date {
  const local = new Date(now.getTime() + OFFSET_MS);
  const endLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 23, 59, 59, 999);
  return new Date(endLocal - OFFSET_MS);
}

export interface MonthRange {
  /** Inicio del mes (inclusive), instante UTC. */
  start: Date;
  /** Inicio del mes siguiente (exclusive), instante UTC. */
  end: Date;
  /** `YYYY-MM-01` del mes (inclusive), para columnas `date`. */
  startDate: string;
  /** `YYYY-MM-01` del mes siguiente (exclusive). */
  endDate: string;
}

/** Rango del mes calendario (Bogotá) que contiene `now`. */
export function monthRange(now: Date): MonthRange {
  const local = new Date(now.getTime() + OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const startLocal = Date.UTC(y, m, 1);
  const endLocal = Date.UTC(y, m + 1, 1);
  return {
    start: new Date(startLocal - OFFSET_MS),
    end: new Date(endLocal - OFFSET_MS),
    startDate: new Date(startLocal).toISOString().slice(0, 10),
    endDate: new Date(endLocal).toISOString().slice(0, 10),
  };
}

export interface WeekRange {
  /** Lunes 00:00 de Bogotá (inclusive), instante UTC. */
  start: Date;
  /** Lunes siguiente 00:00 de Bogotá (exclusive), instante UTC. */
  end: Date;
}

/** Semana lunes 00:00 → domingo 23:59:59.999 (Bogotá) que contiene `now`. */
export function weekRange(now: Date): WeekRange {
  const local = new Date(now.getTime() + OFFSET_MS);
  const sinceMonday = (local.getUTCDay() + 6) % 7; // getUTCDay: 0 = domingo
  const startLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday);
  return { start: new Date(startLocal - OFFSET_MS), end: new Date(startLocal + 7 * DAY_MS - OFFSET_MS) };
}

// ───────────── Cotizador ─────────────

export const CONTINGENCY = 1.2;
export const URGENCY = 1.3;
export const MIN_HOURLY_RATE_COP = 42000;

export interface QuoteInput {
  estimated_hours: number | string | null | undefined;
  hourly_rate_cop: number | string | null | undefined;
  direct_costs_cop: number | string | null | undefined;
}

export interface Quote {
  estimated_hours: number;
  hourly_rate_cop: number;
  contingency: number;
  direct_costs_cop: number;
  total_cop: number;
  urgent_total_cop: number;
}

/** `estimated_hours × hourly_rate_cop × 1,2 + direct_costs_cop`; urgencia ×1,3. Redondeo a pesos. */
export function computeQuote(input: QuoteInput): Quote {
  const hours = num(input.estimated_hours);
  const rate = input.hourly_rate_cop == null ? MIN_HOURLY_RATE_COP : num(input.hourly_rate_cop);
  const direct = num(input.direct_costs_cop);
  const total = Math.round(hours * rate * CONTINGENCY + direct);
  return {
    estimated_hours: hours,
    hourly_rate_cop: rate,
    contingency: CONTINGENCY,
    direct_costs_cop: direct,
    total_cop: total,
    urgent_total_cop: Math.round(total * URGENCY),
  };
}

// ───────────── Reparto ─────────────

export const FUND_SHARE = 0.1;
export const COMMERCIAL_SHARE = 0.1;
export const EXECUTION_SHARE = 0.8;

export interface SplitMember {
  id: string;
  code: string;
  full_name: string;
}

export interface SplitInput {
  amount_cop: number | string | null | undefined;
  platform_fee_cop: number | string | null | undefined;
  sold_by_id: string | null | undefined;
  time_entries: { member_id: string; hours: number | string }[];
  /** Integrantes a listar (normalmente los 4). Si falta alguno con horas o el comercial, se agrega. */
  members: SplitMember[];
}

export interface SplitByMember {
  member_id: string;
  code: string;
  full_name: string;
  hours: number;
  execution_cop: number;
  commercial_cop: number;
  total_cop: number;
}

export interface Split {
  net_cop: number;
  fund_cop: number;
  commercial_cop: number;
  commercial_member_id: string | null;
  execution_cop: number;
  total_hours: number;
  by_member: SplitByMember[];
}

/**
 * neto = amount − platform_fee; 10 % fondo común; 10 % comercial para quien vendió;
 * 80 % ejecución proporcional a las horas registradas. Montos redondeados a pesos.
 */
export function computeSplit(input: SplitInput): Split {
  const net = Math.max(0, num(input.amount_cop) - num(input.platform_fee_cop));
  const fund = Math.round(net * FUND_SHARE);
  const commercial = Math.round(net * COMMERCIAL_SHARE);
  // La ejecución es el resto, para que fondo + comercial + ejecución = neto (en pesos) sin descuadre por redondeo.
  const execution = Math.round(net) - fund - commercial;
  const soldBy = input.sold_by_id ?? null;

  const hoursBy = new Map<string, number>();
  for (const e of input.time_entries) {
    hoursBy.set(e.member_id, (hoursBy.get(e.member_id) ?? 0) + num(e.hours));
  }
  const totalHours = round2([...hoursBy.values()].reduce((a, b) => a + b, 0));

  const members = [...input.members];
  const known = new Set(members.map((m) => m.id));
  for (const id of [...hoursBy.keys(), ...(soldBy ? [soldBy] : [])]) {
    if (!known.has(id)) {
      members.push({ id, code: '?', full_name: 'Integrante desconocido' });
      known.add(id);
    }
  }

  // Reparto por horas con el método del mayor residuo: las partes suman exactamente `execution`.
  const execBy = new Map<string, number>();
  if (totalHours > 0) {
    const shares = members.map((m) => {
      const exact = (execution * round2(hoursBy.get(m.id) ?? 0)) / totalHours;
      return { id: m.id, floor: Math.floor(exact), rest: exact - Math.floor(exact) };
    });
    let left = execution - shares.reduce((a, s) => a + s.floor, 0);
    for (const s of [...shares].sort((a, b) => b.rest - a.rest)) {
      if (left <= 0) break;
      s.floor += 1;
      left -= 1;
    }
    for (const s of shares) execBy.set(s.id, s.floor);
  }

  const by_member = members.map((m) => {
    const hours = round2(hoursBy.get(m.id) ?? 0);
    const exec = execBy.get(m.id) ?? 0;
    const comm = soldBy === m.id ? commercial : 0;
    return {
      member_id: m.id,
      code: m.code,
      full_name: m.full_name,
      hours,
      execution_cop: exec,
      commercial_cop: comm,
      total_cop: exec + comm,
    };
  });

  return {
    net_cop: net,
    fund_cop: fund,
    commercial_cop: commercial,
    commercial_member_id: soldBy,
    execution_cop: execution,
    total_hours: totalHours,
    by_member,
  };
}

// ───────────── Conteos ─────────────

/** `[{ status, count }]` con todos los valores de `statuses`, en ese orden (incluye ceros). */
export function countByStatus<S extends string>(
  rows: { status: S | string }[],
  statuses: readonly S[],
): { status: S; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  return statuses.map((status) => ({ status, count: counts.get(status) ?? 0 }));
}

export interface FunnelMonth {
  contacted: number;
  diagnostics: number;
  quotes: number;
  won: number;
  goals: { contacted: 50; diagnostics: 10; quotes: 3; won: 1 };
}

export const FUNNEL_GOALS = { contacted: 50, diagnostics: 10, quotes: 3, won: 1 } as const;

/**
 * Embudo del mes a partir de actividades `cambio_estado` ya filtradas al mes.
 * Cuenta cuentas distintas por estado destino (repetir el mismo cambio no infla la cifra).
 */
export function funnelFromActivities(
  activities: { id?: string; account_id: string | null; to_status: string | null }[],
): FunnelMonth {
  const sets: Record<'contactado' | 'diagnostico' | 'cotizacion' | 'ganado', Set<string>> = {
    contactado: new Set(),
    diagnostico: new Set(),
    cotizacion: new Set(),
    ganado: new Set(),
  };
  activities.forEach((a, i) => {
    const key = a.to_status as keyof typeof sets;
    if (key in sets) sets[key].add(a.account_id ?? a.id ?? `row-${i}`);
  });
  return {
    contacted: sets.contactado.size,
    diagnostics: sets.diagnostico.size,
    quotes: sets.cotizacion.size,
    won: sets.ganado.size,
    goals: { ...FUNNEL_GOALS },
  };
}

/** Progreso de tareas: hechas / total. */
export function taskProgress(tasks: { status: string }[]): { done: number; total: number; ratio: number } {
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === 'hecho').length;
  return { done, total, ratio: total ? Math.round((done / total) * 100) / 100 : 0 };
}

// ───────────── utilidades ─────────────

function num(v: number | string | null | undefined): number {
  if (v == null || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
