import 'dotenv/config'; // load .env BEFORE the line below reads NODE_ENV
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CommonModule } from './common/common.module';
import { validateEnv } from './config/env.validation';
import { DevModule } from './dev/dev.module';
import { HealthModule } from './health/health.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BreakGlassModule } from './modules/break-glass/break-glass.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { FilesModule } from './modules/files/files.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { RolesModule } from './modules/roles/roles.module';
import { SettingsModule } from './modules/settings/settings.module';
import { StaffModule } from './modules/staff/staff.module';
import { UsersModule } from './modules/users/users.module';
import { PrismaModule } from './prisma/prisma.module';

// The development token route exists ONLY when NODE_ENV=development.
const devOnly = process.env.NODE_ENV === 'development' ? [DevModule] : [];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    CommonModule,
    HealthModule,
    ...devOnly,
    AuthModule,
    StaffModule,
    UsersModule,
    RolesModule,
    BreakGlassModule,
    FilesModule,
    DocumentsModule,
    NotificationsModule,
    SettingsModule,
    AuditModule,
  ],
})
export class AppModule {}
