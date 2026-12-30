import { createHmac } from 'node:crypto';
import { escapeLike } from '../src/common/db';
import { createInviteToken, verifyInviteToken } from '../src/common/invite';
import { likeToRegExp } from './helpers/fake-supabase-accounts';

const SECRET = 's'.repeat(32);
const signBody = (body: string, secret = SECRET) => createHmac('sha256', secret).update(body).digest('base64url');
const b64 = (o: unknown) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

describe('invite: casos borde', () => {
  it('secreto de exactamente 32 caracteres es aceptado; 31 no', () => {
    expect(() => createInviteToken('JP', SECRET)).not.toThrow();
    expect(() => createInviteToken('JP', 's'.repeat(31))).toThrow(/32/);
    expect(() => createInviteToken('JP', '')).toThrow();
  });

  it('ttl por defecto 14 días', () => {
    const t = createInviteToken('SO', SECRET, undefined, 0);
    expect(verifyInviteToken(t, SECRET, 0)).toEqual({ ok: true, code: 'SO', expires_at: 14 * 86_400_000 });
  });

  it('justo en el vencimiento sigue válido; 1 ms después vence', () => {
    const t = createInviteToken('JP', SECRET, 1, 0);
    expect(verifyInviteToken(t, SECRET, 86_400_000).ok).toBe(true);
    expect(verifyInviteToken(t, SECRET, 86_400_001)).toEqual({ ok: false, reason: 'vencido' });
  });

  it('secreto vacío en verificación → inválido', () => {
    const t = createInviteToken('JP', SECRET);
    expect(verifyInviteToken(t, '')).toEqual({ ok: false, reason: 'invalido' });
  });

  it.each([undefined, null, 123, {}, '', '.', 'abc.', '.abc', 'a.b.c'])('token %p → inválido', (t) => {
    expect(verifyInviteToken(t as any, SECRET)).toEqual({ ok: false, reason: 'invalido' });
  });

  it('firma válida pero cuerpo no-JSON → inválido (no lanza)', () => {
    const body = b64('no es json');
    expect(verifyInviteToken(`${body}.${signBody(body)}`, SECRET)).toEqual({ ok: false, reason: 'invalido' });
  });

  it.each([{ c: 'JP' }, { e: 1 }, { c: 1, e: 1 }, { c: 'JP', e: '9999999999999' }, null, 'JP'])(
    'firma válida pero payload mal tipado %p → inválido',
    (payload) => {
      const body = b64(JSON.stringify(payload));
      expect(verifyInviteToken(`${body}.${signBody(body)}`, SECRET)).toEqual({ ok: false, reason: 'invalido' });
    },
  );

  it('firma de longitud distinta no lanza (timingSafeEqual protegido)', () => {
    const [body] = createInviteToken('JP', SECRET).split('.');
    expect(verifyInviteToken(`${body}.corta`, SECRET)).toEqual({ ok: false, reason: 'invalido' });
  });
});

describe('escapeLike', () => {
  it.each([
    ['juan_p@x.co', 'juan\\_p@x.co'],
    ['100%@x.co', '100\\%@x.co'],
    ['a\\b', 'a\\\\b'],
    ['normal@x.co', 'normal@x.co'],
  ])('%p → %p', (input, out) => {
    expect(escapeLike(input)).toBe(out);
  });

  it('el patrón escapado solo coincide con el valor literal', () => {
    expect(likeToRegExp(escapeLike('juan_p@x.co')).test('JUAN_P@x.co')).toBe(true);
    expect(likeToRegExp(escapeLike('juan_p@x.co')).test('juanXp@x.co')).toBe(false);
    expect(likeToRegExp(escapeLike('%')).test('cualquiera')).toBe(false);
  });
});
