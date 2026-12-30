import { PartialType } from '@nestjs/mapped-types';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { MIN_HOURLY_RATE_COP } from '../common/calc';
import {
  BILLING_TYPES,
  BillingType,
  PACKAGE_TYPES,
  PackageType,
  PROJECT_STATUSES,
  ProjectStatus,
  TASK_STATUSES,
  TaskStatus,
} from '../common/enums';

export class ListProjectsQuery {
  @IsOptional() @IsIn(PROJECT_STATUSES) status?: ProjectStatus;
  @IsOptional() @IsUUID() lead_id?: string;
  @IsOptional() @IsUUID() account_id?: string;
}

export class CreateProjectDto {
  @IsString() @IsNotEmpty() name: string;
  @IsOptional() @IsUUID() account_id?: string | null;
  @IsOptional() @IsString() description?: string | null;
  @IsOptional() @IsIn(PROJECT_STATUSES) status?: ProjectStatus;
  @IsOptional() @IsIn(PACKAGE_TYPES) package?: PackageType;
  @IsOptional() @IsIn(BILLING_TYPES) billing?: BillingType;
  @IsOptional() @IsUUID() lead_id?: string | null;
  @IsOptional() @IsUUID() sold_by_id?: string | null;
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(1, { each: true }) @Max(6, { each: true })
  service_line_ids?: number[];
  @IsOptional() @IsNumber() @Min(0) estimated_hours?: number | null;
  /** Tarifa mínima del colectivo: 42.000 COP/h. */
  @IsOptional() @IsNumber() @Min(MIN_HOURLY_RATE_COP) hourly_rate_cop?: number;
  @IsOptional() @IsNumber() @Min(0) direct_costs_cop?: number;
  @IsOptional() @IsNumber() @Min(0) amount_cop?: number | null;
  @IsOptional() @IsNumber() @Min(0) platform_fee_cop?: number;
  @IsOptional() @IsBoolean() advance_paid?: boolean;
  @IsOptional() @IsBoolean() final_paid?: boolean;
  @IsOptional() @IsDateString() start_date?: string | null;
  @IsOptional() @IsDateString() due_date?: string | null;
  @IsOptional() @IsDateString() delivered_at?: string | null;
}

/** Edición parcial. Si cambia `status`, se aplica la misma lógica que `POST /projects/:id/status`. */
export class UpdateProjectDto extends PartialType(CreateProjectDto) {}

export class ChangeProjectStatusDto {
  @IsIn(PROJECT_STATUSES) status: ProjectStatus;
  @IsOptional() @IsString() note?: string;
}

export class CreateTaskDto {
  @IsString() @IsNotEmpty() title: string;
  @IsOptional() @IsIn(TASK_STATUSES) status?: TaskStatus;
  @IsOptional() @IsUUID() assignee_id?: string | null;
  @IsOptional() @IsDateString() due_date?: string | null;
  @IsOptional() @IsInt() @Min(0) position?: number;
}

export class UpdateTaskDto extends PartialType(CreateTaskDto) {}

export class CreateTimeEntryDto {
  @IsUUID() member_id: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(9999.99) hours: number;
  @IsOptional() @IsDateString() worked_on?: string;
  @IsOptional() @IsString() note?: string;
}
