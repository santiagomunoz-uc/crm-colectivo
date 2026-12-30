import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module';
import { ProjectsController, TasksController, TimeEntriesController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
  imports: [MembersModule],
  controllers: [ProjectsController, TasksController, TimeEntriesController],
  providers: [ProjectsService],
})
export class ProjectsModule {}
