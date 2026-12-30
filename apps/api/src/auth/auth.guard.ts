import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { escapeLike } from '../common/db';
import { InjectSupabase } from '../supabase/supabase.module';
import { IS_PUBLIC_KEY } from './public.decorator';

/** Guard global: exige `Authorization: Bearer <access_token>` válido de Supabase Auth. */
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectSupabase() private readonly supabase: SupabaseClient,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers?.authorization;
    const match = header?.match(/^Bearer\s+(.+)$/i);
    if (!match) throw new UnauthorizedException('Falta el token (Authorization: Bearer)');

    let user;
    try {
      const { data, error } = await this.supabase.auth.getUser(match[1].trim());
      if (error || !data?.user) throw new UnauthorizedException('Token inválido o vencido');
      user = data.user;
    } catch (e) {
      if (e instanceof UnauthorizedException) throw e;
      throw new UnauthorizedException('No se pudo validar el token');
    }
    // Solo los integrantes del colectivo: members.auth_user_id = user.id, o members.email = correo del usuario
    // (en ese caso se vincula auth_user_id en el primer acceso).
    const memberId = await this.resolveMember(user.id, user.email ?? null);
    if (!memberId) throw new ForbiddenException('Tu usuario no está registrado como integrante del colectivo');
    req.user = { id: user.id, email: user.email, member_id: memberId };
    return true;
  }

  private async resolveMember(authUserId: string, email: string | null): Promise<string | null> {
    const byId = await this.supabase.from('members').select('id').eq('auth_user_id', authUserId).maybeSingle();
    if (byId.data) return byId.data.id as string;
    if (!email) return null;
    const normalized = email.trim().toLowerCase();
    const byEmail = await this.supabase
      .from('members')
      .select('id, email, auth_user_id')
      .ilike('email', escapeLike(normalized))
      .maybeSingle();
    if (!byEmail.data || byEmail.data.auth_user_id) return null;
    // Comparación literal: ILIKE solo sirve para ignorar mayúsculas, nunca como patrón.
    if (String(byEmail.data.email ?? '').trim().toLowerCase() !== normalized) return null;
    await this.supabase.from('members').update({ auth_user_id: authUserId }).eq('id', byEmail.data.id);
    return byEmail.data.id as string;
  }
}
