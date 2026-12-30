import { qualify } from './qualification';

const full = {
  kind: 'empresa',
  recent_award: 'Contrato SECOP 2026',
  service_line_id: 2,
  channel: 'correo',
  email: 'ventas@acme.co',
  phone: null,
  website: null,
  platform_url: null,
  owner_id: 'm1',
  offer: 'Automatizar la línea de empaque',
  conflict: false,
};

describe('qualify', () => {
  it('forma y etiquetas exactas, en orden', () => {
    const q = qualify(full, [{ is_decision_maker: true }]);
    expect(q).toEqual({
      score: 6,
      ready: true,
      checks: [
        { key: 'senal', label: 'Señal de compra', ok: true },
        { key: 'linea', label: 'Encaja con una línea', ok: true },
        { key: 'canal', label: 'Sabemos cómo contactarlo', ok: true },
        { key: 'responsable', label: 'Tiene responsable', ok: true },
        { key: 'oferta', label: 'Sabemos qué ofrecerle', ok: true },
        { key: 'decisor', label: 'Sabemos quién decide', ok: true },
      ],
    });
  });

  it('cuenta vacía: 0 y no lista', () => {
    const q = qualify({});
    expect(q.score).toBe(0);
    expect(q.ready).toBe(false);
    expect(q.checks.every((c) => !c.ok)).toBe(true);
  });

  const ok = (a: object, key: string, contacts?: { is_decision_maker?: boolean }[]) =>
    qualify(a, contacts).checks.find((c) => c.key === key)!.ok;

  it('señal: proyecto abierto o recent_award no vacío', () => {
    expect(ok({ kind: 'proyecto_abierto' }, 'senal')).toBe(true);
    expect(ok({ kind: 'empresa', recent_award: 'X' }, 'senal')).toBe(true);
    expect(ok({ kind: 'empresa', recent_award: '   ' }, 'senal')).toBe(false);
    expect(ok({ kind: 'empresa', recent_award: null }, 'senal')).toBe(false);
  });

  it('canal: channel y algún medio no vacío', () => {
    expect(ok({ channel: 'telefono', phone: '300' }, 'canal')).toBe(true);
    expect(ok({ channel: 'plataforma', platform_url: 'https://w.com/j' }, 'canal')).toBe(true);
    expect(ok({ channel: 'formulario', website: 'acme.co' }, 'canal')).toBe(true);
    expect(ok({ channel: 'correo' }, 'canal')).toBe(false);
    expect(ok({ channel: 'correo', email: '  ' }, 'canal')).toBe(false);
    expect(ok({ channel: null, email: 'a@b.co' }, 'canal')).toBe(false);
  });

  it('oferta con solo espacios = false', () => {
    expect(ok({ offer: '   ' }, 'oferta')).toBe(false);
    expect(ok({ offer: '' }, 'oferta')).toBe(false);
    expect(ok({ offer: 'x' }, 'oferta')).toBe(true);
  });

  it('decisor: algún contacto is_decision_maker; sin contactos = false', () => {
    expect(ok(full, 'decisor')).toBe(false);
    expect(ok(full, 'decisor', [])).toBe(false);
    expect(ok(full, 'decisor', [{ is_decision_maker: false }, {}])).toBe(false);
    expect(ok(full, 'decisor', [{ is_decision_maker: false }, { is_decision_maker: true }])).toBe(true);
  });

  it('listo = canal && responsable && oferta && !conflict (no depende de señal, línea ni decisor)', () => {
    expect(qualify({ ...full, kind: 'empresa', recent_award: null, service_line_id: null }).ready).toBe(true);
    expect(qualify({ ...full, owner_id: null }).ready).toBe(false);
    expect(qualify({ ...full, offer: ' ' }).ready).toBe(false);
    expect(qualify({ ...full, channel: null }).ready).toBe(false);
  });

  it('con conflicto nunca está listo, aunque cumpla los 6', () => {
    const q = qualify({ ...full, conflict: true }, [{ is_decision_maker: true }]);
    expect(q.score).toBe(6);
    expect(q.ready).toBe(false);
  });
});
