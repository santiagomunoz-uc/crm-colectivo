import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccountsModule } from './accounts/accounts.module';
import { AiModule } from './ai/ai.module';
import { ActivitiesModule } from './activities/activities.module';
import { AuthModule } from './auth/auth.module';
import { CronModule } from './cron/cron.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { HealthController } from './health/health.controller';
import { MembersModule } from './members/members.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PreferencesModule } from './preferences/preferences.module';
import { ProjectsModule } from './projects/projects.module';
import { ProspectingModule } from './prospecting/prospecting.module';
import { RegistroModule } from './registro/registro.module';
import { ServiceLinesModule } from './service-lines/service-lines.module';
import { SupabaseModule } from './supabase/supabase.module';
import { TemplatesModule } from './templates/templates.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env'], cache: true }),
    SupabaseModule,
    AuthModule,
    MembersModule,
    PreferencesModule,
    ServiceLinesModule,
    TemplatesModule,
    AccountsModule,
    ActivitiesModule,
    ProjectsModule,
    DashboardModule,
    ProspectingModule,
    RegistroModule,
    AiModule,
    NotificationsModule,
    CronModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
