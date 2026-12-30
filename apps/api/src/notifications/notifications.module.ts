import { Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import { ListNotificationsQuery } from './notifications.dto';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** Las del integrante autenticado, más nuevas primero, + `unread`. Genera antes las pendientes (barrido perezoso). */
  @Get()
  list(@Query() q: ListNotificationsQuery, @CurrentUser() user?: AuthUser) {
    return this.notifications.list(user!.member_id!, q);
  }

  // Antes de ':id/read' (no chocan, pero así queda explícito).
  @Post('read-all')
  @HttpCode(200)
  readAll(@CurrentUser() user?: AuthUser) {
    return this.notifications.markAllRead(user!.member_id!);
  }

  @Post(':id/read')
  @HttpCode(200)
  read(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user?: AuthUser) {
    return this.notifications.markRead(user!.member_id!, id);
  }
}

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
