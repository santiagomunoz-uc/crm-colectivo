import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { MESSAGE_LANGUAGES, MessageLanguage, TEMPLATE_AUDIENCES, TemplateAudience } from '../common/enums';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateTemplateDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @IsIn(MESSAGE_LANGUAGES) language: MessageLanguage;
  @IsIn(TEMPLATE_AUDIENCES) audience: TemplateAudience;
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(4000) body: string;
}

export class UpdateTemplateDto extends PartialType(CreateTemplateDto) {}
