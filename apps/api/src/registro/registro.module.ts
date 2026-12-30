import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  GoneException,
  Injectable,
  Module,
  NotFoundException,
  Post,
  Query,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SupabaseClient } from '@supabase/supabase-js';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { Public } from '../auth/public.decorator';
import { escapeLike } from '../common/db';
import { verifyInviteToken } from '../common/invite';
import { InjectSupabase } from '../supabase/supabase.module';

export class RegistroDto {
  @IsString() @MaxLength(500) token!: string;
  @IsEmail({}, { message: 'Correo inválido' }) @MaxLength(254) email!: string;
  @IsString() @MinLength(10, { message: 'La contraseña debe tener al menos 10 caracteres' }) @MaxLength(72) password!: string;
}

/**
 * Registro con enlace personal: cada integrante recibe un token firmado (scripts/invite-links.mjs),
 * abre /registro?t=…, pone su correo y contraseña, y aquí se crea su usuario y se vincula a `members`.
 * El registro público de Supabase puede (y debe) estar desactivado: esto usa la API de administración.
 */
@Injectable()
export class RegistroService {
  constructor(
    @InjectSupabase() private readonly db: SupabaseClient,
    private readonly config: ConfigService,
  ) {}

  private async memberFor(token: string) {
    const check = verifyInviteToken(token, this.config.get<string>('INVITE_SECRET') ?? '');
    if (!check.ok) {
      if (check.reason === 'vencido') throw new GoneException('El enlace venció. Pide uno nuevo.');
      throw new NotFoundException('Enlace inválido');
    }
    const { data, error } = await this.db
      .from('members')
      .select('id, code, full_name, role, color, auth_user_id')
      .eq('code', check.code)
      .maybeSingle();
    if (error || !data) throw new NotFoundException('Enlace inválido');
    return data;
  }

  async info(token: string) {
    const m = await this.memberFor(token);
    return { code: m.code, full_name: m.full_name, role: m.role, color: m.color, used: Boolean(m.auth_user_id) };
  }

  async register(dto: RegistroDto) {
    const m = await this.memberFor(dto.token);
    if (m.auth_user_id) throw new ConflictException('Este enlace ya se usó. Entra con tu correo y contraseña.');
    const email = dto.email.trim().toLowerCase();

    const taken = await this.db.from('members').select('id').ilike('email', escapeLike(email)).neq('id', m.id).maybeSingle();
    if (taken.data) throw new ConflictException('Ese correo ya está registrado por otro integrante.');

    const { data, error } = await this.db.auth.admin.createUser({
      email,
      password: dto.password,
      email_confirm: true,
      user_metadata: { full_name: m.full_name, member_code: m.code },
    });
    if (error || !data.user) {
      if (/already|registered|exists/i.test(error?.message ?? '')) {
        throw new ConflictException('Ya existe un usuario con ese correo.');
      }
      throw new BadRequestException(error?.message ?? 'No se pudo crear el usuario');
    }

    // Vincular solo si nadie se adelantó con el mismo enlace (auth_user_id sigue vacío)
    const { data: linked, error: linkErr } = await this.db
      .from('members')
      .update({ email, auth_user_id: data.user.id })
      .eq('id', m.id)
      .is('auth_user_id', null)
      .select('id');
    if (linkErr || !linked?.length) {
      await this.db.auth.admin.deleteUser(data.user.id);
      throw new ConflictException('Este enlace ya se usó. Entra con tu correo y contraseña.');
    }
    return { ok: true, code: m.code, full_name: m.full_name, email };
  }
}

@Controller('registro')
export class RegistroController {
  constructor(private readonly registro: RegistroService) {}

  @Public()
  @Get()
  info(@Query('t') token: string) {
    if (!token) throw new BadRequestException('Falta el enlace');
    return this.registro.info(token);
  }

  @Public()
  @Post()
  register(@Body() dto: RegistroDto) {
    return this.registro.register(dto);
  }
}

@Module({ controllers: [RegistroController], providers: [RegistroService] })
export class RegistroModule {}
