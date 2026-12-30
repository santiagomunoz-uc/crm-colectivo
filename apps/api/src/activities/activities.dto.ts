import { IsIn, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { ACTIVITY_TYPES, ActivityType, CONTACT_CHANNELS, ContactChannel } from '../common/enums';

export class ListActivitiesQuery {
  @IsOptional() @IsUUID() account_id?: string;
  @IsOptional() @IsUUID() project_id?: string;
}

export class CreateActivityDto {
  @IsOptional() @IsUUID() account_id?: string;
  @IsOptional() @IsUUID() project_id?: string;
  @IsOptional() @IsUUID() member_id?: string;
  @IsIn(ACTIVITY_TYPES) type: ActivityType;
  @IsOptional() @IsIn(CONTACT_CHANNELS) channel?: ContactChannel;
  @IsString() @IsNotEmpty() summary: string;
  @IsOptional() @IsISO8601() occurred_at?: string;
}
