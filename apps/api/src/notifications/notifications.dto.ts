import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { QueryBoolean } from '../common/validation';
import { NOTIFICATIONS_MAX_LIMIT } from './notifications.constants';

export class ListNotificationsQuery {
  @IsOptional() @QueryBoolean() @IsBoolean() unread?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(NOTIFICATIONS_MAX_LIMIT) limit?: number;
}
