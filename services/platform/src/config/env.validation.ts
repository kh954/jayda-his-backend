import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

/** The only JWT secret value that may be used in development. It is public and fake. */
export const DEV_JWT_SECRET = 'dev-only-fake-secret-not-for-real-use';

/**
 * Every environment variable the service needs.
 * The app refuses to start if one is missing or wrong (see `validateEnv`).
 */
export class EnvVars {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV: 'development' | 'test' | 'production' = 'development';

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT!: number;

  @IsString()
  @MinLength(1)
  SERVICE_NAME!: string;

  /** Example: api/v1/inventory (must start with api/v1/) */
  @Matches(/^api\/v1\/[a-z0-9-]+$/, {
    message: 'API_PREFIX must look like api/v1/<service>',
  })
  API_PREFIX!: string;

  /** Used by the running app. On Neon this may be the pooled string. */
  @IsString()
  @MinLength(1)
  DATABASE_URL!: string;

  /** Used by the Prisma command line only (see prisma.config.ts). */
  @IsOptional()
  @IsString()
  DIRECT_URL?: string;

  /** Used by `prisma migrate dev` only. */
  @IsOptional()
  @IsString()
  SHADOW_DATABASE_URL?: string;

  @IsString()
  @MinLength(16)
  JWT_SECRET!: string;

  /** Comma separated list of allowed browser origins. */
  @IsString()
  @MinLength(1)
  CORS_ORIGIN!: string;

  // ---- platform-service only (all optional, defaults below) ----

  /** Lifetime of the access token issued by POST /auth/login and /auth/refresh. */
  @IsInt()
  @Min(1)
  @Max(1440)
  ACCESS_TOKEN_TTL_MINUTES: number = 60;

  @IsInt()
  @Min(1)
  @Max(90)
  REFRESH_TOKEN_TTL_DAYS: number = 7;

  /** Consecutive failed logins inside the window that lock the account. */
  @IsInt()
  @Min(3)
  @Max(20)
  LOGIN_MAX_FAILED_ATTEMPTS: number = 5;

  @IsInt()
  @Min(1)
  @Max(1440)
  LOGIN_LOCK_WINDOW_MINUTES: number = 15;

  /** Longest break-glass grant a user may request. */
  @IsInt()
  @Min(5)
  @Max(1440)
  BREAK_GLASS_MAX_MINUTES: number = 240;

  /** Folder for stored files (scans, signatures, rendered documents). Never inside Git. */
  @IsString()
  @MinLength(1)
  FILE_STORAGE_DIR: string = './storage';

  @IsInt()
  @Min(1)
  @Max(50)
  FILE_MAX_MB: number = 10;

  @IsInt()
  @Min(1)
  @Max(10)
  NOTIFICATION_MAX_ATTEMPTS: number = 3;
}

export function validateEnv(config: Record<string, unknown>): EnvVars {
  const validated = plainToInstance(EnvVars, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length > 0) {
    const lines = errors.map(
      (e) =>
        `  - ${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`,
    );
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  if (
    validated.NODE_ENV === 'production' &&
    validated.JWT_SECRET === DEV_JWT_SECRET
  ) {
    throw new Error(
      'Invalid environment configuration: the development JWT secret must not be used in production',
    );
  }
  return validated;
}
