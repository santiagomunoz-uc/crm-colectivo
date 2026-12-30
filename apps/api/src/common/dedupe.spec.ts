import { dedupeKeys, DedupeIndex, domainOf, findDuplicates, matchReason, normalizeName, normalizePlatformUrl } from './dedupe';

describe('normalizeName', () => {
  it.each([
    ['Ingeniería S.A.S.', 'ingenieria'],
    ['ingenieria sas', 'ingenieria'],
    ['INGENIERÍA  SAS', 'ingenieria'],
    ['Taller Bravo S.A.', 'taller bravo'],
    ['Taller Bravo SA', 'taller bravo'],
    ['Metalmecánica Ñandú Ltda.', 'metalmecanica nandu'],
    ['Flotas Andinas Limitada', 'flotas andinas'],
    ['Acme, Inc.', 'acme'],
    ['Acme LLC', 'acme'],
    ['Müller GmbH', 'muller'],
    ['Construcciones Pérez S.L.', 'construcciones perez'],
    ['Construcciones Pérez SL', 'construcciones perez'],
    ['Aceros del Norte S.A. de C.V.', 'aceros del norte'],
    ['Aceros del Norte SA de CV', 'aceros del norte'],
    ['Rossi S.p.A.', 'rossi'],
    ['Van Dijk B.V.', 'van dijk'],
    ['Smith & Co. Ltd', 'smith'], // varios sufijos seguidos
    ['Global Corp.', 'global'],
    ['Global Corporation', 'global'],
    ['Global Company', 'global'],
    ['Pérez y Cía.', 'perez y'],
    ['  Talleres   "El Sol"  ', 'talleres el sol'],
    ['Sasaki Motors', 'sasaki motors'], // "sa" dentro de una palabra no es sufijo
    ['Corp Andina', 'corp andina'], // solo sufijos al final
  ])('%j → %j', (input, out) => {
    expect(normalizeName(input)).toBe(out);
  });

  it('vacíos → cadena vacía; un nombre que es solo sufijo no queda vacío', () => {
    expect(normalizeName('')).toBe('');
    expect(normalizeName('   ')).toBe('');
    expect(normalizeName(null)).toBe('');
    expect(normalizeName(undefined)).toBe('');
    expect(normalizeName('...')).toBe('');
    expect(normalizeName('S.A.')).toBe('s a');
  });
});

describe('domainOf', () => {
  it.each([
    ['https://www.tallerbravo.com.co/contacto', 'tallerbravo.com.co'],
    ['http://tallerbravo.com.co', 'tallerbravo.com.co'],
    ['tallerbravo.com.co/', 'tallerbravo.com.co'],
    ['www.TallerBravo.com.co', 'tallerbravo.com.co'],
    ['https://tallerbravo.com.co:8080/a?b=c#d', 'tallerbravo.com.co'],
    ['tallerbravo.com.co?x=1', 'tallerbravo.com.co'],
    ['ventas@tallerbravo.com.co', 'tallerbravo.com.co'],
    ['  Ventas@TallerBravo.com.co ', 'tallerbravo.com.co'],
    ['https://shop.tallerbravo.com', 'shop.tallerbravo.com'],
  ])('%j → %j', (input, out) => {
    expect(domainOf(input)).toBe(out);
  });

  it.each([
    'juan@gmail.com',
    'juan@hotmail.es',
    'juan@outlook.com',
    'juan@yahoo.com.co',
    'juan@live.com',
    'juan@icloud.com',
    'juan@protonmail.com',
    'juan@proton.me',
  ])('correo gratuito %j → null', (email) => {
    expect(domainOf(email)).toBeNull();
  });

  it.each(['https://www.workana.com/job/planos-cad', 'linkedin.com/company/x', 'https://community.secop.gov.co/Public/x'])(
    'sitio compartido %j → null',
    (v) => expect(domainOf(v)).toBeNull(),
  );

  it.each(['', '   ', null, undefined, 'N/A', 'sin web', 'http://', 'localhost'])('%j → null', (v) => {
    expect(domainOf(v as never)).toBeNull();
  });
});

describe('normalizePlatformUrl', () => {
  it('quita query, hash y / final; el resto es exacto', () => {
    expect(normalizePlatformUrl('https://www.workana.com/job/planos-cad?ref=home#top')).toBe(
      'https://www.workana.com/job/planos-cad',
    );
    expect(normalizePlatformUrl('https://www.workana.com/job/planos-cad/')).toBe('https://www.workana.com/job/planos-cad');
    expect(normalizePlatformUrl('https://www.workana.com/job/planos-cad//')).toBe('https://www.workana.com/job/planos-cad');
    expect(normalizePlatformUrl(' https://x.com/a#frag ')).toBe('https://x.com/a');
    expect(normalizePlatformUrl('https://x.com/A')).not.toBe(normalizePlatformUrl('https://x.com/a'));
  });
  it('vacíos → cadena vacía', () => {
    expect(normalizePlatformUrl('')).toBe('');
    expect(normalizePlatformUrl(null)).toBe('');
    expect(normalizePlatformUrl('/')).toBe('');
    expect(normalizePlatformUrl('?a=1')).toBe('');
  });
});

describe('dedupeKeys / matchReason', () => {
  it('el dominio sale del website o, si no hay, del correo corporativo', () => {
    expect(dedupeKeys({ name: 'X', website: 'https://a.com', email: 'v@b.com' }).domain).toBe('a.com');
    expect(dedupeKeys({ name: 'X', website: '', email: 'v@b.com' }).domain).toBe('b.com');
    expect(dedupeKeys({ name: 'X', website: 'nope', email: 'v@gmail.com' }).domain).toBeNull();
  });
  it('enlace > dominio > nombre; claves vacías nunca coinciden', () => {
    const a = dedupeKeys({ name: 'Acme', website: 'acme.com', platform_url: 'https://w.com/j/1' });
    expect(matchReason(a, dedupeKeys({ name: 'Acme', website: 'acme.com', platform_url: 'https://w.com/j/1/' }))).toBe('enlace');
    expect(matchReason(a, dedupeKeys({ name: 'Acme', website: 'acme.com' }))).toBe('dominio');
    expect(matchReason(a, dedupeKeys({ name: 'ACME S.A.S.' }))).toBe('nombre');
    expect(matchReason(dedupeKeys({ name: '' }), dedupeKeys({ name: '' }))).toBeNull();
    expect(matchReason(dedupeKeys({}), dedupeKeys({}))).toBeNull();
  });
});

describe('findDuplicates', () => {
  const existing = [
    { id: '1', name: 'Ingeniería S.A.S.', status: 'frio', owner_code: 'SM', website: 'https://www.ingenieria.co', email: null, platform_url: null },
    { id: '2', name: 'Taller Bravo', status: 'contactado', owner_code: null, website: null, email: 'ventas@bravo.com', platform_url: null },
    { id: '3', name: 'Proyecto CAD', status: 'frio', website: null, email: null, platform_url: 'https://www.workana.com/job/cad-123' },
    { id: '4', name: 'Juan Pérez', status: 'frio', website: null, email: 'juan@gmail.com', platform_url: null },
    { id: '5', name: '', status: 'frio', website: '', email: '', platform_url: '' },
  ];

  it('nombre con tildes y sufijo distinto', () => {
    expect(findDuplicates({ name: 'ingenieria sas' }, existing)).toEqual([
      { id: '1', name: 'Ingeniería S.A.S.', status: 'frio', owner_code: 'SM', reason: 'nombre' },
    ]);
  });

  it('dominio: www., http/https, rutas; correo corporativo vs web', () => {
    expect(findDuplicates({ name: 'Otra', website: 'http://ingenieria.co/servicios' }, existing)[0]).toMatchObject({ id: '1', reason: 'dominio' });
    expect(findDuplicates({ name: 'Otra', email: 'info@ingenieria.co' }, existing)[0]).toMatchObject({ id: '1', reason: 'dominio' });
    expect(findDuplicates({ name: 'Otra', website: 'https://bravo.com' }, existing)[0]).toMatchObject({ id: '2', reason: 'dominio', owner_code: null });
  });

  it('gmail se ignora para el dominio', () => {
    expect(findDuplicates({ name: 'Pedro Gómez', email: 'pedro@gmail.com' }, existing)).toEqual([]);
  });

  it('enlace de plataforma sin query/hash/barra final', () => {
    expect(findDuplicates({ name: 'Nuevo', platform_url: 'https://www.workana.com/job/cad-123/?ref=x#y' }, existing)).toEqual([
      { id: '3', name: 'Proyecto CAD', status: 'frio', owner_code: null, reason: 'enlace' },
    ]);
  });

  it('entradas vacías nunca coinciden (ni con filas vacías)', () => {
    expect(findDuplicates({ name: '', website: '', email: '', platform_url: '' }, existing)).toEqual([]);
    expect(findDuplicates({ name: '  ' }, existing)).toEqual([]);
    expect(findDuplicates({}, existing)).toEqual([]);
  });

  it('una cuenta aparece una sola vez (con el motivo más fuerte) y respeta el límite', () => {
    const dup = findDuplicates({ name: 'Ingenieria', website: 'ingenieria.co' }, existing);
    expect(dup).toHaveLength(1);
    expect(dup[0].reason).toBe('dominio');
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, name: 'Acme', status: 'frio' }));
    expect(findDuplicates({ name: 'ACME Inc.' }, many)).toHaveLength(5);
    expect(findDuplicates({ name: 'ACME Inc.' }, many, 2)).toHaveLength(2);
  });

  it('DedupeIndex sirve para comparar filas del mismo archivo', () => {
    const idx = new DedupeIndex<number>();
    idx.add({ name: 'Alfa SAS', website: 'alfa.com' }, 0);
    expect(idx.find({ name: 'Beta', email: 'x@alfa.com' })).toEqual([{ value: 0, reason: 'dominio' }]);
    expect(idx.find({ name: 'alfa' })).toEqual([{ value: 0, reason: 'nombre' }]);
    expect(idx.find({ name: 'Gamma' })).toEqual([]);
  });
});
