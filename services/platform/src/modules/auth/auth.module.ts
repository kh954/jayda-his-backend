import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

/** JwtModule comes from the global CommonModule (same secret the guard of every service verifies). */
@Module({ controllers: [AuthController], providers: [AuthService] })
export class AuthModule {}
