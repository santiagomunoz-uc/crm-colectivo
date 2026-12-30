import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { ACCOUNT_KINDS, AccountKind } from '../../common/enums';
import { SEARCH_REGIONS, SearchRegion } from './search.constants';

export const SEARCH_DEFAULT_RESULTS = 10;

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class SearchProspectsDto {
  @trim()
  @IsString()
  @Length(10, 300, { message: 'La consulta debe tener entre 10 y 300 caracteres' })
  query: string;

  @IsOptional() @IsIn(SEARCH_REGIONS) region?: SearchRegion;
  @IsOptional() @IsIn(ACCOUNT_KINDS) kind?: AccountKind;
  @IsOptional() @IsInt() @Min(1) @Max(6) service_line_id?: number;
  @IsOptional() @IsInt() @Min(5) @Max(15) max_results?: number;
}
