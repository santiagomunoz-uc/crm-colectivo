import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Token de registro firmado (sin tabla): base64url({c: código, e: vence en ms}) + "." + HMAC-SHA256.
 * Un solo uso en la práctica: el registro se rechaza si el integrante ya tiene auth_user_id.
 */
export interface InvitePayload {
  c: string; // JP | SM | SO | MO
  e: number; // vencimiento (epoch ms)
}

const b64url = (buf: Buffer) => buf.toString('base64url');

function sign(data: string, secret: string): string {
  return b64url(createHmac('sha256', secret).update(data).digest());
}

export function createInviteToken(code: string, secret: string, ttlDays = 14, now = Date.now()): string {
  if (!secret || secret.length < 32) throw new Error('INVITE_SECRET debe tener al menos 32 caracteres');
  const body = b64url(Buffer.from(JSON.stringify({ c: code, e: now + ttlDays * 86_400_000 } satisfies InvitePayload)));
  return `${body}.${sign(body, secret)}`;
}

export type InviteCheck = { ok: true; code: string; expires_at: number } | { ok: false; reason: 'invalido' | 'vencido' };

export function verifyInviteToken(token: string, secret: string, now = Date.now()): InviteCheck {
  if (!secret || typeof token !== 'string') return { ok: false, reason: 'invalido' };
  const [body, sig] = token.split('.');
  if (!body || !sig) return { ok: false, reason: 'invalido' };
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: 'invalido' };
  let payload: InvitePayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'invalido' };
  }
  if (typeof payload?.c !== 'string' || typeof payload?.e !== 'number') return { ok: false, reason: 'invalido' };
  if (payload.e < now) return { ok: false, reason: 'vencido' };
  return { ok: true, code: payload.c, expires_at: payload.e };
}
