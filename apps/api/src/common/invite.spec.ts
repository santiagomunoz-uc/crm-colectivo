import { createInviteToken, verifyInviteToken } from './invite';

const SECRET = 'x'.repeat(40);

describe('token de registro', () => {
  it('firma y verifica', () => {
    const t = createInviteToken('SM', SECRET, 14, 1_000);
    expect(verifyInviteToken(t, SECRET, 2_000)).toEqual({ ok: true, code: 'SM', expires_at: 1_000 + 14 * 86_400_000 });
  });
  it('rechaza otra clave o un token alterado', () => {
    const t = createInviteToken('SM', SECRET);
    expect(verifyInviteToken(t, 'y'.repeat(40))).toEqual({ ok: false, reason: 'invalido' });
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ c: 'JP', e: 9e15 })).toString('base64url');
    expect(verifyInviteToken(`${forged}.${sig}`, SECRET)).toEqual({ ok: false, reason: 'invalido' });
    expect(verifyInviteToken(body, SECRET)).toEqual({ ok: false, reason: 'invalido' });
  });
  it('detecta vencidos', () => {
    const t = createInviteToken('MO', SECRET, 1, 0);
    expect(verifyInviteToken(t, SECRET, 2 * 86_400_000)).toEqual({ ok: false, reason: 'vencido' });
  });
  it('exige un secreto largo', () => {
    expect(() => createInviteToken('JP', 'corto')).toThrow();
  });
});
