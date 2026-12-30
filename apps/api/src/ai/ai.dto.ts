import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import {
  CONTACT_CHANNELS,
  ContactChannel,
  MESSAGE_LANGUAGES,
  MessageLanguage,
  OUTREACH_STEPS,
  OutreachStep,
} from '../common/enums';
import { TrimOptional } from '../common/validation';

export class GenerateMessageDto {
  @IsUUID() account_id: string;
  @IsIn(OUTREACH_STEPS) step: OutreachStep;
  @IsOptional() @IsIn(CONTACT_CHANNELS) channel?: ContactChannel;
  @IsOptional() @IsUUID() template_id?: string;
  @IsOptional() @IsIn(MESSAGE_LANGUAGES) language?: MessageLanguage;
  @IsOptional() @TrimOptional() @IsString() @MaxLength(500) instructions?: string;
}

export interface GeneratedMessage {
  subject: string | null;
  body: string;
  language: MessageLanguage;
  channel: ContactChannel;
  step: OutreachStep;
  missing: string[];
  model: string;
}

