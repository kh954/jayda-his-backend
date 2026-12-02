import 'dotenv/config'; // load .env BEFORE the line below reads NODE_ENV
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CommonModule } from './common/common.module';
import { validateEnv } from './config/env.validation';
import { DevModule } from './dev/dev.module';
import { HealthModule } from './health/health.module';
import { ExampleModule } from './modules/example/example.module';
import { PrismaModule } from './prisma/prisma.module';

// The development token route exists ONLY when NODE_ENV=development.
const devOnly = process.env.NODE_ENV === 'development' ? [DevModule] : [];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    CommonModule,
    HealthModule,
    ExampleModule, // pattern only: delete in your real service
    ...devOnly,
    // Your feature modules go here: ItemsModule, StoresModule, ...
  ],
})
export class AppModule {}
