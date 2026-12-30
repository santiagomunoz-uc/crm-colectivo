import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { User } from '@supabase/supabase-js';

/** `member_id` lo pone el guard: integrante vinculado al usuario. */
export type AuthUser = Pick<User, 'id' | 'email'> & { member_id?: string };

/** Usuario de Supabase Auth validado por el guard. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  return ctx.switchToHttp().getRequest().user;
});
