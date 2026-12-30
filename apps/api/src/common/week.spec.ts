import { weekRange } from './calc';

describe('weekRange (lunes 00:00 Bogotá, UTC−5)', () => {
  const week = (iso: string) => {
    const w = weekRange(new Date(iso));
    return [w.start.toISOString(), w.end.toISOString()];
  };
  const DEC = ['2026-12-21T05:00:00.000Z', '2026-12-28T05:00:00.000Z'];

  it('martes a media mañana', () => expect(week('2026-12-22T15:00:00.000Z')).toEqual(DEC));
  it('lunes 00:00 exacto en Bogotá empieza semana', () => expect(week('2026-12-21T05:00:00.000Z')).toEqual(DEC));
  it('domingo 23:59 Bogotá (lunes 04:59 UTC) sigue en la semana anterior', () =>
    expect(week('2026-12-28T04:59:59.999Z')).toEqual(DEC));
  it('lunes 05:00 UTC ya es la semana siguiente', () =>
    expect(week('2026-12-28T05:00:00.000Z')).toEqual(['2026-12-28T05:00:00.000Z', '2027-01-04T05:00:00.000Z']));
  it('cruza año (jueves 31-dic Bogotá → semana del 28)', () =>
    expect(week('2027-01-01T03:00:00.000Z')).toEqual(['2026-12-28T05:00:00.000Z', '2027-01-04T05:00:00.000Z']));
});
