import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AccountsController, ContactsController } from './accounts.controller';
import { AccountsService } from './accounts.service';

@Module({
  imports: [MembersModule, NotificationsModule],
  controllers: [AccountsController, ContactsController],
  providers: [AccountsService],
  exports: [AccountsService],
})
export class AccountsModule {}
