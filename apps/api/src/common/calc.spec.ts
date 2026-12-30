import {
  bogotaDate,
  computeQuote,
  computeSplit,
  countByStatus,
  endOfToday,
  funnelFromActivities,
  monthRange,
  nextFollowupAt,
  statusChangePatch,
  taskProgress,
  updatesLastContact,
} from './calc';
import { LEAD_STATUSES, PROJECT_STATUSES } from './enums';

const NOW = new Date('2026-12-22T15:00:00.000Z'); // 10:00 en Bogotá
const days = (n: number) => new Date(NOW.getTime() + n * 86400000).toISOString();

describe('seguimiento en frío', () => {
  it.each([
    ['contactado', days(3)],
    ['seguimiento_1', days(4)],
    ['seguimiento_2', null],
    ['respondio', days(2)],
    ['diagnostico', days(2)],
    ['cotizacion', days(2)],
    ['ganado', null],
    ['perdido', null],
    ['descartado', null],
    ['frio', null],
  ] as const)('%s → %s', (status, expected) => {
    const d = nextFollowupAt(status, NOW);
    expect(d ? d.toISOString() : null).toBe(expected);
  });

  it('solo contactado/seguimiento_1/seguimiento_2 actualizan last_contact_at', () => {
    const touching = LEAD_STATUSES.filter(updatesLastContact);
    expect(touching).toEqual(['contactado', 'seguimiento_1', 'seguimiento_2']);
  });

  it('statusChangePatch arma el patch completo', () => {
    expect(statusChangePatch('contactado', NOW)).toEqual({
      status: 'contactado',
      next_followup_at: days(3),
      last_contact_at: NOW.toISOString(),
    });
    expect(statusChangePatch('diagnostico', NOW)).toEqual({ status: 'diagnostico', next_followup_at: days(2) });
    expect(statusChangePatch('seguimiento_2', NOW)).toEqual({
      status: 'seguimiento_2',
      next_followup_at: null,
      last_contact_at: NOW.toISOString(),
    });
  });
});

describe('reparto (plan de negocio)', () => {
  const members = [
    { id: 'jp', code: 'JP', full_name: 'Juan Pablo Rondón' },
    { id: 'sm', code: 'SM', full_name: 'Santiago Muñoz' },
    { id: 'so', code: 'SO', full_name: 'Sara Ortegón' },
    { id: 'mo', code: 'MO', full_name: 'Michel Osorio' },
  ];

  it('neto 1.000.000: Sara (vendió) 20 h y Michel 12 h → 600.000 / 300.000 / fondo 100.000', () => {
    const split = computeSplit({
      amount_cop: 1_000_000,
      platform_fee_cop: 0,
      sold_by_id: 'so',
      time_entries: [
        { member_id: 'so', hours: 12 },
        { member_id: 'so', hours: 8 },
        { member_id: 'mo', hours: '12.00' },
      ],
      members,
    });
    expect(split.net_cop).toBe(1_000_000);
    expect(split.fund_cop).toBe(100_000);
    expect(split.commercial_cop).toBe(100_000);
    expect(split.commercial_member_id).toBe('so');
    expect(split.execution_cop).toBe(800_000);
    expect(split.total_hours).toBe(32);
    const sara = split.by_member.find((m) => m.code === 'SO')!;
    const michel = split.by_member.find((m) => m.code === 'MO')!;
    expect(sara).toMatchObject({ hours: 20, execution_cop: 500_000, commercial_cop: 100_000, total_cop: 600_000 });
    expect(michel).toMatchObject({ hours: 12, execution_cop: 300_000, commercial_cop: 0, total_cop: 300_000 });
    expect(split.by_member.find((m) => m.code === 'JP')!.total_cop).toBe(0);
    const repartido = split.by_member.reduce((a, m) => a + m.total_cop, 0) + split.fund_cop;
    expect(repartido).toBe(split.net_cop);
  });

  it('descuenta la comisión de plataforma del neto', () => {
    const split = computeSplit({
      amount_cop: 1_100_000,
      platform_fee_cop: 100_000,
      sold_by_id: null,
      time_entries: [],
      members,
    });
    expect(split.net_cop).toBe(1_000_000);
    expect(split.commercial_member_id).toBeNull();
    expect(split.total_hours).toBe(0);
    expect(split.by_member.every((m) => m.total_cop === 0)).toBe(true);
  });

  it('sin monto el neto es 0', () => {
    const split = computeSplit({ amount_cop: null, platform_fee_cop: 0, sold_by_id: 'jp', time_entries: [], members });
    expect(split).toMatchObject({ net_cop: 0, fund_cop: 0, commercial_cop: 0, execution_cop: 0 });
  });
});

describe('cotizador', () => {
  it('25 h × 42.000 × 1,2 = 1.260.000', () => {
    const q = computeQuote({ estimated_hours: 25, hourly_rate_cop: 42000, direct_costs_cop: 0 });
    expect(q).toEqual({
      estimated_hours: 25,
      hourly_rate_cop: 42000,
      contingency: 1.2,
      direct_costs_cop: 0,
      total_cop: 1_260_000,
      urgent_total_cop: 1_638_000,
    });
  });

  it('suma costos directos y acepta strings numéricos', () => {
    const q = computeQuote({ estimated_hours: '10', hourly_rate_cop: '50000.00', direct_costs_cop: '200000' });
    expect(q.total_cop).toBe(800_000);
  });

  it('sin horas da 0 y tarifa por defecto 42.000', () => {
    const q = computeQuote({ estimated_hours: null, hourly_rate_cop: null, direct_costs_cop: null });
    expect(q).toMatchObject({ estimated_hours: 0, hourly_rate_cop: 42000, total_cop: 0, urgent_total_cop: 0 });
  });
});

describe('fechas (Bogotá, UTC−5)', () => {
  it('monthRange de diciembre', () => {
    const r = monthRange(NOW);
    expect(r.startDate).toBe('2026-12-01');
    expect(r.endDate).toBe('2027-01-01');
    expect(r.start.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(r.end.toISOString()).toBe('2027-01-01T05:00:00.000Z');
  });

  it('a las 23:00 de Bogotá del 31 de enero sigue siendo enero', () => {
    const r = monthRange(new Date('2027-02-01T04:00:00.000Z'));
    expect(r.startDate).toBe('2027-01-01');
    expect(r.endDate).toBe('2027-02-01');
  });

  it('endOfToday y bogotaDate', () => {
    expect(endOfToday(NOW).toISOString()).toBe('2026-12-23T04:59:59.999Z');
    expect(bogotaDate(NOW)).toBe('2026-12-22');
    expect(bogotaDate(new Date('2026-12-23T03:00:00.000Z'))).toBe('2026-12-22');
  });
});

describe('conteos', () => {
  it('countByStatus incluye todos los estados, con ceros', () => {
    const res = countByStatus([{ status: 'frio' }, { status: 'frio' }, { status: 'ganado' }], LEAD_STATUSES);
    expect(res).toHaveLength(LEAD_STATUSES.length);
    expect(res[0]).toEqual({ status: 'frio', count: 2 });
    expect(res.find((r) => r.status === 'ganado')!.count).toBe(1);
    expect(countByStatus([], PROJECT_STATUSES).every((r) => r.count === 0)).toBe(true);
  });

  it('funnelFromActivities cuenta cuentas distintas', () => {
    const f = funnelFromActivities([
      { account_id: 'a', to_status: 'contactado' },
      { account_id: 'a', to_status: 'contactado' },
      { account_id: 'b', to_status: 'contactado' },
      { account_id: 'b', to_status: 'diagnostico' },
      { account_id: 'c', to_status: 'cotizacion' },
      { account_id: 'c', to_status: 'ganado' },
      { account_id: 'd', to_status: 'perdido' },
    ]);
    expect(f).toEqual({
      contacted: 2,
      diagnostics: 1,
      quotes: 1,
      won: 1,
      goals: { contacted: 50, diagnostics: 10, quotes: 3, won: 1 },
    });
  });

  it('taskProgress', () => {
    expect(taskProgress([{ status: 'hecho' }, { status: 'pendiente' }, { status: 'hecho' }, { status: 'en_progreso' }])).toEqual({
      done: 2,
      total: 4,
      ratio: 0.5,
    });
    expect(taskProgress([])).toEqual({ done: 0, total: 0, ratio: 0 });
  });
});
