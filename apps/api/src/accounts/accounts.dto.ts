import { OmitType, PartialType } from '@nestjs/mapped-types';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ACCOUNT_KINDS,
  AccountKind,
  BILLING_TYPES,
  BillingType,
  CONTACT_CHANNELS,
  ContactChannel,
  LEAD_STATUSES,
  LeadStatus,
  PACKAGE_TYPES,
  PackageType,
} from '../common/enums';
import { QueryBoolean, TrimOptional } from '../common/validation';

export class ListAccountsQuery {
  @IsOptional() @IsIn(LEAD_STATUSES) status?: LeadStatus;
  @IsOptional() @IsUUID() owner_id?: string;
  @IsOptional() @IsIn(ACCOUNT_KINDS) kind?: AccountKind;
  @IsOptional() @TrimOptional() @IsString() region?: string;
  @IsOptional() @TrimOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @QueryBoolean() @IsBoolean() priority_only?: boolean;
  @IsOptional() @QueryBoolean() @IsBoolean() due?: boolean;
}

export class CreateAccountDto {
  @IsString() @IsNotEmpty() name: string;
  @IsOptional() @IsIn(ACCOUNT_KINDS) kind?: AccountKind;
  /** Estado inicial (por defecto `frio`). Si se envía, se aplican las reglas de seguimiento. */
  @IsOptional() @IsIn(LEAD_STATUSES) status?: LeadStatus;
  @IsOptional() @IsInt() @Min(1) @Max(32767) priority?: number | null;
  @IsOptional() @IsString() country?: string | null;
  @IsOptional() @IsString() city?: string | null;
  @IsOptional() @IsString() region?: string | null;
  @IsOptional() @IsString() sector?: string | null;
  @IsOptional() @IsString() recent_award?: string | null;
  @IsOptional() @IsString() award_month?: string | null;
  @IsOptional() @IsString() offer?: string | null;
  @IsOptional() @IsString() website?: string | null;
  @IsOptional() @IsString() email?: string | null;
  @IsOptional() @IsString() phone?: string | null;
  @IsOptional() @IsIn(CONTACT_CHANNELS) channel?: ContactChannel | null;
  @IsOptional() @IsString() language?: string | null;
  @IsOptional() @IsUUID() owner_id?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(6) service_line_id?: number | null;
  @IsOptional() @IsString() platform?: string | null;
  @IsOptional() @IsString() platform_url?: string | null;
  @IsOptional() @IsNumber() @Min(0) budget_min_usd?: number | null;
  @IsOptional() @IsNumber() @Min(0) budget_max_usd?: number | null;
  @IsOptional() @IsInt() @Min(0) proposals_count?: number | null;
  @IsOptional() @IsString() source?: string | null;
  @IsOptional() @IsString() notes?: string | null;
  @IsOptional() @IsISO8601() last_contact_at?: string | null;
  @IsOptional() @IsISO8601() next_followup_at?: string | null;
  // ── Prospección (0003) ──
  /** Quién consiguió el prospecto; por defecto el integrante autenticado. */
  @IsOptional() @IsUUID() added_by?: string | null;
  @IsOptional() @IsString() source_url?: string | null;
  /** Cliente del empleador / competidor: no se contacta. */
  @IsOptional() @IsBoolean() conflict?: boolean;
  @IsOptional() @IsString() conflict_note?: string | null;
}

/** Edición parcial: no incluye `status` (para eso `POST /accounts/:id/status`). */
export class UpdateAccountDto extends PartialType(OmitType(CreateAccountDto, ['status'] as const)) {
  @IsOptional() @IsISO8601() verified_at?: string | null;
}

export class ChangeStatusDto {
  @IsIn(LEAD_STATUSES) status: LeadStatus;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsUUID() member_id?: string;
}

export class ConvertAccountDto {
  @IsString() @IsNotEmpty() name: string;
  @IsOptional() @IsIn(PACKAGE_TYPES) package?: PackageType;
  @IsOptional() @IsIn(BILLING_TYPES) billing?: BillingType;
  @IsOptional() @IsUUID() lead_id?: string;
  @IsOptional() @IsUUID() sold_by_id?: string;
  @IsOptional() @IsNumber() @Min(0) amount_cop?: number;
  @IsOptional() @IsNumber() @Min(0) estimated_hours?: number;
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(1, { each: true }) @Max(6, { each: true }) service_line_ids?: number[];
}

export class CreateContactDto {
  @IsString() @IsNotEmpty() full_name: string;
  @IsOptional() @IsString() position?: string | null;
  @IsOptional() @IsString() email?: string | null;
  @IsOptional() @IsString() phone?: string | null;
  @IsOptional() @IsString() linkedin?: string | null;
  @IsOptional() @IsBoolean() is_decision_maker?: boolean;
}

export class UpdateContactDto extends PartialType(CreateContactDto) {}
