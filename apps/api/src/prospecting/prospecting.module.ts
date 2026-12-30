import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { MembersModule } from '../members/members.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProspectingController } from './prospecting.controller';
import { ProspectingService } from './prospecting.service';
import { ProspectSearchController } from './search/search.controller';
import { ProspectSearchService } from './search/search.service';

@Module({
  imports: [MembersModule, AiModule, NotificationsModule],
  controllers: [ProspectingController, ProspectSearchController],
  providers: [ProspectingService, ProspectSearchService],
})
export class ProspectingModule {}
