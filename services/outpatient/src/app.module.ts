import 'dotenv/config'; // load .env BEFORE the line below reads NODE_ENV
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CommonModule } from './common/common.module';
import { validateEnv } from './config/env.validation';
import { DevModule } from './dev/dev.module';
import { HealthModule } from './health/health.module';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { AuditModule } from './modules/audit/audit.module';
import { ClinicSetupModule } from './modules/clinic-setup/clinic-setup.module';
import { CoreModule } from './modules/core/core.module';
import { DoctorsModule } from './modules/doctors/doctors.module';
import { QueueModule } from './modules/queue/queue.module';
import { SchedulesModule } from './modules/schedules/schedules.module';
import { WaitlistModule } from './modules/waitlist/waitlist.module';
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
    CoreModule,
    ClinicSetupModule,
    DoctorsModule,
    SchedulesModule,
    AppointmentsModule,
    QueueModule,
    WaitlistModule,
    AuditModule,
  ],
})
export class AppModule {}
