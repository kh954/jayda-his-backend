# service-template

The starting kit for every Jayda backend service. **Copy it, never edit your copy of the shared plumbing without telling the first developer.**
Stack: NestJS 12, Prisma 7 (PostgreSQL), Swagger, Jest, Node 24.

## What is already built (do not rebuild)

| Item | Where |
|---|---|
| Validated environment (app refuses to start if a variable is missing) | `src/config/env.validation.ts` |
| Prisma connection through the standard PostgreSQL adapter | `src/prisma/` |
| Request id (`X-Request-Id`) and request logging | `src/common/middleware`, `src/common/interceptors` |
| One error body for every error | `src/common/filters/all-exceptions.filter.ts`, helpers in `src/common/errors/app.exception.ts` |
| Token check + permission check (global guard) | `src/common/guards/auth.guard.ts`, decorators `@Public()`, `@RequirePermission('x.y.z')`, `@CurrentUser()` |
| Dev token route `POST /dev/token` (only when `NODE_ENV=development`) | `src/dev/` |
| Pagination (`page`, `pageSize`, `sort`) | `src/common/dto/pagination.dto.ts` |
| Audit row + outbox event helpers (same transaction as the data change) | `src/common/events/transaction-helpers.ts` |
| Idempotency for creating POSTs | `src/common/idempotency/idempotency.service.ts` |
| Swagger at `/docs`, JSON at `/docs-json`, Swagger CLI plugin | `src/setup-app.ts`, `nest-cli.json` |
| Health `GET <prefix>/health` | `src/health/` |
| Shared fake IDs | `src/common/seed-ids.ts` (same list as `docs/seed-identities.md`) |
| Standard tables: audit_event, outbox_event, inbox_event, idempotency_key | `prisma/schema.prisma` |
| Pattern module (DTO, controller, service, spec): **copy the style, then delete it** | `src/modules/example/` |

## Create a new service from this template

1. Copy the folder: `services/<name>/` (for example `services/inventory`).
2. Rename: `"name"` in `package.json`; in `.env` set `PORT`, `SERVICE_NAME`, `API_PREFIX`, and the three database URLs (names from the table in `docs/DEVELOPER_GUIDE.md`).
3. Install and create the database structure:

```bash
cp .env.example .env            # then edit it (Windows PowerShell: Copy-Item .env.example .env)
npm install                     # also runs "prisma generate"
npx prisma migrate dev --name init
```

4. **First time only, for the first developer (the template itself):** add the trigger migration that makes `audit_event` append-only:

```bash
npx prisma migrate dev --create-only --name block_updates_on_audit_event
# open the new prisma/migrations/<timestamp>_block_updates_on_audit_event/migration.sql
# and paste the contents of prisma/sql/immutable-tables.sql into it, then:
npx prisma migrate dev
```

Every other developer already gets these migrations from Git, so they only run `npx prisma migrate dev`.

5. Run it:

```bash
npm run start:dev
# http://localhost:<PORT>/docs                    Swagger
# http://localhost:<PORT>/<API_PREFIX>/health     health (needs the database)
```

6. Get a test token in Swagger: `POST /<API_PREFIX>/dev/token` with `{"permissions":["example.write"]}`, copy `accessToken`, press **Authorize** in Swagger.

## Commands

| Command | What it does |
|---|---|
| `npm run start:dev` | Run with auto reload |
| `npm test` | Unit tests (Jest, no database needed) |
| `npm run test:e2e` | End-to-end tests of the plumbing (no database needed) |
| `npm run lint` / `npm run format` | oxlint / Prettier |
| `npm run prisma:migrate` | `prisma migrate dev` (create/apply migrations locally) |
| `npm run prisma:deploy` | `prisma migrate deploy` (apply committed migrations, used for demos and servers) |
| `npm run prisma:seed` | Insert synthetic data |
| `npm run prisma:studio` | Browse the database in the browser |
| `npm run openapi:export` | Writes `openapi.json` (commit it) |

## Rules (short version)
Never commit `.env`. Never `prisma db push` on a shared database. Cross-service references are plain UUID columns (no foreign key) and go in `docs/reference-register.md`. Errors: throw the helpers from `app.exception.ts`. Full rules: `docs/DEVELOPER_GUIDE.md`.

Needs **Node 24** (`.nvmrc`). Jest cannot load Nest 12 on older Node versions.
