import {
  bogotaDate,
  computeQuote,
  computeSplit,
  countByStatus,
  endOfToday,
  funnelFromActivities,
  MIN_HOURLY_RATE_COP,
  monthRange,
  Split,
  taskProgress,
} from './calc';
import { LEAD_STATUSES } from './enums';

const members = [
  { id: 'jp', code: 'JP', full_name: 'Juan Pablo Rondón' },
  { id: 'sm', code: 'SM', full_name: 'Santiago Muñoz' },
  { id: 'so', code: 'SO', full_name: 'Sara Ortegón' },
  { id: 'mo', code: 'MO', full_name: 'Michel Osorio' },
];

/** fondo + lo que recibe cada integrante */
const distributed = (s: Split) => s.fund_cop + s.by_member.reduce((a, m) => a + m.total_cop, 0);
const byCode = (s: Split, code: string) => s.by_member.find((m) => m.code === code)!;

describe('computeSplit · casos borde', () => {
  it('fondo + comercial + ejecución = neto exacto aunque el 10 % no sea entero', () => {
    // 1.000.005 × 10 % = 100.000,5 → redondear fondo y comercial por separado sumaba 1 peso de más
    const s = computeSplit({ amount_cop: 1_000_005, platform_fee_cop: 0, sold_by_id: 'jp', time_entries: [{ member_id: 'sm', hours: 1 }], members });
    expect(s.fund_cop + s.commercial_cop + s.execution_cop).toBe(s.net_cop);
    expect(distributed(s)).toBe(1_000_005);
  });

  it('el reparto de ejecución por horas suma exactamente la ejecución (horas iguales entre 3)', () => {
    // 800.000 / 3 = 266.666,67 → redondear cada parte daba 800.001
    const s = computeSplit({
      amount_cop: 1_000_000,
      platform_fee_cop: 0,
      sold_by_id: 'jp',
      time_entries: [
        { member_id: 'sm', hours: 1 },
        { member_id: 'so', hours: 1 },
        { member_id: 'mo', hours: 1 },
      ],
      members,
    });
    expect(s.by_member.reduce((a, m) => a + m.execution_cop, 0)).toBe(s.execution_cop);
    expect(distributed(s)).toBe(s.net_cop);
    // ninguna parte se aleja más de 1 peso de la proporción exacta
    for (const code of ['SM', 'SO', 'MO']) expect(Math.abs(byCode(s, code).execution_cop - 800_000 / 3)).toBeLessThan(1);
  });

  it.each([
    [999_999, 'sm', [3, 7, 11]],
    [1_234_567.89, 'mo', [0.25, 0.5, 0.33]],
    [50_001, 'so', [1, 1, 1, 1]],
    [7, 'jp', [1, 2]],
  ] as const)('reparte sin perder ni crear pesos: monto %p, vendió %s, horas %p', (amount, soldBy, hours) => {
    const s = computeSplit({
      amount_cop: amount,
      platform_fee_cop: 0,
      sold_by_id: soldBy,
      time_entries: hours.map((h, i) => ({ member_id: members[i % 4].id, hours: h })),
      members,
    });
    // montos en pesos enteros: con centavos en el neto, las partes suman el neto redondeado
    expect(s.fund_cop + s.commercial_cop + s.execution_cop).toBe(Math.round(s.net_cop));
    expect(s.by_member.reduce((a, m) => a + m.execution_cop, 0)).toBe(s.execution_cop);
    expect(distributed(s)).toBe(Math.round(s.net_cop));
    for (const m of s.by_member) expect(Number.isInteger(m.execution_cop)).toBe(true);
    for (const m of s.by_member) expect(m.total_cop).toBe(m.execution_cop + m.commercial_cop);
  });

  it('comisión de plataforma mayor que el monto → neto 0 (no negativo)', () => {
    const s = computeSplit({ amount_cop: 100_000, platform_fee_cop: 250_000, sold_by_id: 'so', time_entries: [{ member_id: 'so', hours: 5 }], members });
    expect(s).toMatchObject({ net_cop: 0, fund_cop: 0, commercial_cop: 0, execution_cop: 0, total_hours: 5 });
    expect(s.by_member.every((m) => m.total_cop === 0)).toBe(true);
  });

  it('monto null con horas: todo en 0 pero las horas se reportan', () => {
    const s = computeSplit({ amount_cop: null, platform_fee_cop: null, sold_by_id: null, time_entries: [{ member_id: 'sm', hours: '4.50' }], members });
    expect(s.net_cop).toBe(0);
    expect(s.total_hours).toBe(4.5);
    expect(byCode(s, 'SM')).toMatchObject({ hours: 4.5, execution_cop: 0, total_cop: 0 });
  });

  it('acepta numeric de Postgres como string y valores basura como 0', () => {
    const s = computeSplit({ amount_cop: '1000000.00', platform_fee_cop: 'abc', sold_by_id: 'jp', time_entries: [{ member_id: 'jp', hours: '' }, { member_id: 'sm', hours: '2' }], members });
    expect(s.net_cop).toBe(1_000_000);
    expect(s.total_hours).toBe(2);
    expect(byCode(s, 'SM').execution_cop).toBe(800_000);
  });

  it('integrantes con horas que no vendieron: solo ejecución; el comercial solo comercial', () => {
    const s = computeSplit({
      amount_cop: 2_000_000,
      platform_fee_cop: 0,
      sold_by_id: 'jp',
      time_entries: [
        { member_id: 'sm', hours: 10 },
        { member_id: 'mo', hours: 30 },
      ],
      members,
    });
    expect(byCode(s, 'JP')).toMatchObject({ hours: 0, execution_cop: 0, commercial_cop: 200_000, total_cop: 200_000 });
    expect(byCode(s, 'SM')).toMatchObject({ execution_cop: 400_000, commercial_cop: 0 });
    expect(byCode(s, 'MO')).toMatchObject({ execution_cop: 1_200_000, commercial_cop: 0 });
    expect(byCode(s, 'SO').total_cop).toBe(0);
    expect(distributed(s)).toBe(2_000_000);
  });

  it('quien vendió y además trabajó recibe comercial + ejecución', () => {
    const s = computeSplit({ amount_cop: 1_000_000, platform_fee_cop: 0, sold_by_id: 'sm', time_entries: [{ member_id: 'sm', hours: 1 }], members });
    expect(byCode(s, 'SM')).toMatchObject({ execution_cop: 800_000, commercial_cop: 100_000, total_cop: 900_000 });
  });

  it('agrega integrantes desconocidos (con horas o como comercial) al final', () => {
    const s = computeSplit({
      amount_cop: 1_000_000,
      platform_fee_cop: 0,
      sold_by_id: 'ext-vendedor',
      time_entries: [{ member_id: 'ext-horas', hours: 2 }],
      members,
    });
    expect(s.by_member.map((m) => m.member_id)).toEqual(['jp', 'sm', 'so', 'mo', 'ext-horas', 'ext-vendedor']);
    expect(s.by_member[4]).toMatchObject({ code: '?', execution_cop: 800_000 });
    expect(s.by_member[5]).toMatchObject({ code: '?', commercial_cop: 100_000 });
    expect(distributed(s)).toBe(1_000_000);
  });

  it('no muta la lista de integrantes recibida', () => {
    const list = [...members];
    computeSplit({ amount_cop: 1, platform_fee_cop: 0, sold_by_id: 'x', time_entries: [], members: list });
    expect(list).toHaveLength(4);
  });

  // Comportamiento actual documentado; cómo repartir lo no asignado es una decisión de negocio (ver reporte).
  it('sin horas registradas: el 80 % de ejecución queda sin asignar (by_member en 0)', () => {
    const s = computeSplit({ amount_cop: 1_000_000, platform_fee_cop: 0, sold_by_id: 'jp', time_entries: [], members });
    expect(s.execution_cop).toBe(800_000);
    expect(s.by_member.reduce((a, m) => a + m.execution_cop, 0)).toBe(0);
    expect(distributed(s)).toBe(200_000);
  });

  it('sin sold_by: el 10 % comercial se calcula pero nadie lo recibe', () => {
    const s = computeSplit({ amount_cop: 1_000_000, platform_fee_cop: 0, sold_by_id: undefined, time_entries: [{ member_id: 'sm', hours: 1 }], members });
    expect(s.commercial_member_id).toBeNull();
    expect(s.commercial_cop).toBe(100_000);
    expect(s.by_member.every((m) => m.commercial_cop === 0)).toBe(true);
    expect(distributed(s)).toBe(900_000);
  });

  it.todo('DECISIÓN DE NEGOCIO: sin horas, ¿la ejecución (80 %) va al fondo, al lead o queda pendiente? Hoy no se asigna');
  it.todo('DECISIÓN DE NEGOCIO: sin sold_by, ¿el 10 % comercial va al fondo? Hoy no se asigna a nadie');
});

describe('computeQuote · casos borde', () => {
  it('horas null → solo costos directos (la urgencia también los multiplica)', () => {
    expect(computeQuote({ estimated_hours: null, hourly_rate_cop: 42000, direct_costs_cop: 100_000 })).toEqual({
      estimated_hours: 0,
      hourly_rate_cop: 42000,
      contingency: 1.2,
      direct_costs_cop: 100_000,
      total_cop: 100_000,
      urgent_total_cop: 130_000,
    });
  });

  it('costos directos 0 / undefined', () => {
    expect(computeQuote({ estimated_hours: 1, hourly_rate_cop: 42000, direct_costs_cop: 0 }).total_cop).toBe(50_400);
    expect(computeQuote({ estimated_hours: 1, hourly_rate_cop: 42000, direct_costs_cop: undefined }).total_cop).toBe(50_400);
  });

  it('urgente = total × 1,3 redondeado a pesos', () => {
    const q = computeQuote({ estimated_hours: 1, hourly_rate_cop: 42000, direct_costs_cop: 0 });
    expect(q.urgent_total_cop).toBe(65_520);
    const q2 = computeQuote({ estimated_hours: 0.33, hourly_rate_cop: 42001, direct_costs_cop: 1 });
    expect(q2.total_cop).toBe(Math.round(0.33 * 42001 * 1.2 + 1));
    expect(q2.urgent_total_cop).toBe(Math.round(q2.total_cop * 1.3));
    expect(Number.isInteger(q2.total_cop) && Number.isInteger(q2.urgent_total_cop)).toBe(true);
  });

  it('evita errores de coma flotante (3 h × 45.000 × 1,2 = 162.000)', () => {
    expect(computeQuote({ estimated_hours: 3, hourly_rate_cop: 45000, direct_costs_cop: 0 }).total_cop).toBe(162_000);
  });

  it('tarifa ausente usa el mínimo; tarifa 0 explícita se respeta como 0', () => {
    expect(computeQuote({ estimated_hours: 2, hourly_rate_cop: undefined, direct_costs_cop: 0 }).hourly_rate_cop).toBe(MIN_HOURLY_RATE_COP);
    expect(computeQuote({ estimated_hours: 2, hourly_rate_cop: 0, direct_costs_cop: 0 }).total_cop).toBe(0);
  });
});

describe('fechas Bogotá · bordes de mes y día', () => {
  it('23:59 Bogotá del último día del mes sigue en ese mes', () => {
    const r = monthRange(new Date('2026-12-01T04:59:00.000Z')); // 30-nov 23:59 Bogotá
    expect(r).toMatchObject({ startDate: '2026-11-01', endDate: '2026-12-01' });
    expect(r.start.toISOString()).toBe('2026-11-01T05:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-12-01T05:00:00.000Z');
  });

  it('medianoche UTC (19:00 Bogotá del día anterior) pertenece al mes anterior', () => {
    expect(monthRange(new Date('2026-12-01T00:00:00.000Z')).startDate).toBe('2026-11-01');
  });

  it('00:00 Bogotá del día 1 ya es el mes nuevo', () => {
    expect(monthRange(new Date('2026-12-01T05:00:00.000Z')).startDate).toBe('2026-12-01');
  });

  it('cambio de año: 31-dic 23:59:59.999 Bogotá vs 1-ene 00:00', () => {
    expect(monthRange(new Date('2027-01-01T04:59:59.999Z'))).toMatchObject({ startDate: '2026-12-01', endDate: '2027-01-01' });
    expect(monthRange(new Date('2027-01-01T05:00:00.000Z'))).toMatchObject({ startDate: '2027-01-01', endDate: '2027-02-01' });
  });

  it('febrero bisiesto', () => {
    expect(monthRange(new Date('2028-02-15T12:00:00.000Z'))).toMatchObject({ startDate: '2028-02-01', endDate: '2028-03-01' });
    expect(monthRange(new Date('2028-03-01T04:59:00.000Z')).startDate).toBe('2028-02-01');
  });

  it('endOfToday: a las 00:00, 19:00 (medianoche UTC) y 23:59:59.999 Bogotá', () => {
    expect(endOfToday(new Date('2026-12-22T05:00:00.000Z')).toISOString()).toBe('2026-12-23T04:59:59.999Z');
    expect(endOfToday(new Date('2026-12-23T00:00:00.000Z')).toISOString()).toBe('2026-12-23T04:59:59.999Z');
    expect(endOfToday(new Date('2026-12-23T04:59:59.999Z')).toISOString()).toBe('2026-12-23T04:59:59.999Z');
    expect(endOfToday(new Date('2026-12-23T05:00:00.000Z')).toISOString()).toBe('2026-12-24T04:59:59.999Z');
  });

  it('bogotaDate cambia exactamente a las 05:00 UTC', () => {
    expect(bogotaDate(new Date('2026-12-01T04:59:59.999Z'))).toBe('2026-11-30');
    expect(bogotaDate(new Date('2026-12-01T05:00:00.000Z'))).toBe('2026-12-01');
  });
});

describe('conteos · casos borde', () => {
  it('countByStatus ignora estados que no están en la lista', () => {
    const res = countByStatus([{ status: 'raro' }, { status: 'frio' }], LEAD_STATUSES);
    expect(res.reduce((a, r) => a + r.count, 0)).toBe(1);
    expect(res.map((r) => r.status)).toEqual([...LEAD_STATUSES]);
  });

  it('funnelFromActivities: sin account_id cuenta cada actividad aparte; to_status null o ajeno se ignora', () => {
    const f = funnelFromActivities([
      { id: 'x1', account_id: null, to_status: 'contactado' },
      { id: 'x2', account_id: null, to_status: 'contactado' },
      { account_id: null, to_status: 'contactado' },
      { account_id: 'a', to_status: null },
      { account_id: 'a', to_status: 'respondio' },
    ]);
    expect(f).toMatchObject({ contacted: 3, diagnostics: 0, quotes: 0, won: 0 });
  });

  it('funnel devuelve una copia nueva de las metas', () => {
    const a = funnelFromActivities([]);
    (a.goals as { contacted: number }).contacted = 0;
    expect(funnelFromActivities([]).goals.contacted).toBe(50);
  });

  it('taskProgress redondea ratio a 2 decimales', () => {
    expect(taskProgress([{ status: 'hecho' }, { status: 'pendiente' }, { status: 'pendiente' }]).ratio).toBe(0.33);
    expect(taskProgress([{ status: 'hecho' }, { status: 'hecho' }, { status: 'pendiente' }]).ratio).toBe(0.67);
    expect(taskProgress([{ status: 'hecho' }]).ratio).toBe(1);
  });
});
