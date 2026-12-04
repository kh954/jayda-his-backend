import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// The Prisma command line (migrate, studio, db seed) uses the DIRECT connection.
// On Neon the pooled string (used by the running app) does not work for migrations.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '',
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
