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

  // ---- outpatient-service only (all optional, defaults below) ----

  /** IANA time zone of the hospital. Schedules are written in this local time. */
  @IsString()
  @MinLength(3)
  HOSPITAL_TIMEZONE: string = 'Africa/Cairo';

  /** How far ahead POST /slots/generate creates slots by default. */
  @IsInt()
  @Min(1)
  @Max(26)
  SLOT_HORIZON_WEEKS: number = 6;

  /** Default length of a slot hold while reception registers the patient. */
  @IsInt()
  @Min(1)
  @Max(60)
  SLOT_HOLD_MINUTES: number = 10;

  /** A booked patient can be marked no-show this many minutes after the start time. */
  @IsInt()
  @Min(0)
  @Max(240)
  NO_SHOW_GRACE_MINUTES: number = 30;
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
