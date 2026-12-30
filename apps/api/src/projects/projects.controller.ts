import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../auth/current-user.decorator';
import {
  ChangeProjectStatusDto,
  CreateProjectDto,
  CreateTaskDto,
  CreateTimeEntryDto,
  ListProjectsQuery,
  UpdateProjectDto,
  UpdateTaskDto,
} from './projects.dto';
import { ProjectsService } from './projects.service';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@Query() q: ListProjectsQuery) {
    return this.projects.list(q);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.findOne(id);
  }

  @Post()
  create(@Body() dto: CreateProjectDto) {
    return this.projects.create(dto);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProjectDto, @CurrentUser() user?: AuthUser) {
    return this.projects.update(id, dto, user?.id);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.remove(id);
  }

  @Post(':id/status')
  changeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeProjectStatusDto,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.projects.changeStatus(id, dto, user?.id);
  }

  @Post(':id/tasks')
  addTask(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateTaskDto) {
    return this.projects.addTask(id, dto);
  }

  @Post(':id/time-entries')
  addTimeEntry(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateTimeEntryDto) {
    return this.projects.addTimeEntry(id, dto);
  }
}

@Controller('tasks')
export class TasksController {
  constructor(private readonly projects: ProjectsService) {}

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTaskDto) {
    return this.projects.updateTask(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.removeTask(id);
  }
}

@Controller('time-entries')
export class TimeEntriesController {
  constructor(private readonly projects: ProjectsService) {}

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.removeTimeEntry(id);
  }
}
