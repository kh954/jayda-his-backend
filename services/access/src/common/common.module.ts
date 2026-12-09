import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { EnvVars } from '../config/env.validation';
import { AuthGuard } from './guards/auth.guard';
import { IdempotencyService } from './idempotency/idempotency.service';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvVars, true>) => ({
        secret: config.get('JWT_SECRET', { infer: true }),
        signOptions: { algorithm: 'HS256', expiresIn: '8h' },
      }),
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, IdempotencyService],
  exports: [JwtModule, IdempotencyService],
})
export class CommonModule {}
