import { ArrayMaxSize, IsArray, IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { TrimOptional } from '../common/validation';

export const IMPORT_MAX_ROWS = 500;

export class CheckDuplicateDto {
  @IsString() name: string;
  @IsOptional() @IsString() website?: string | null;
  @IsOptional() @IsString() email?: string | null;
  @IsOptional() @IsString() platform_url?: string | null;
}

export class ImportDto {
  /** Fuente del lote (SECOP II, TED, Workana…); se usa como `source` de las filas que no traen. */
  @TrimOptional() @IsString() @IsNotEmpty() source: string;
  @IsOptional() @TrimOptional() @IsString() file_name?: string | null;
  @IsBoolean() dry_run: boolean;
  /** Filas con los mismos campos que `POST /api/accounts`; se validan una por una en el servicio. */
  @IsArray()
  @ArrayMaxSize(IMPORT_MAX_ROWS, { message: `Máximo ${IMPORT_MAX_ROWS} filas por importación` })
  rows: unknown[];
}
