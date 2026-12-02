# AI context: Jayda HIS backend

Read this first. It is for AI coding assistants and for developers. Full human guide: `docs/DEVELOPER_GUIDE.md`. Explanation of the template: `docs/TEMPLATE_EXPLAINED.md`.

## Project
Hospital information system for an OB-GYN hospital, built as 8 NestJS microservices, **one PostgreSQL database per service**. This phase: each service works alone with its own database, REST endpoints, Swagger, Postman and Jest tests. **Services do not call each other yet** (integration is a later phase).

Stack: NestJS 12, Prisma 7 (PostgreSQL, driver adapter `@prisma/adapter-pg`), class-validator DTOs, Swagger, Jest, oxlint, Prettier, Node 24. Windows + PowerShell is common on this team.

## Layout
```
services/<name>/      one self-contained NestJS project per service (own package.json, prisma/, migrations)
service-template/     the starting kit. Copy it to services/<name>/. Never edit the template for one service
docs/                 team contract and shared documents (see below)
scripts/              create-local-databases.sql
```
Services: platform 3001, access 3002, outpatient 3003, clinical 3004, fertility 3005, inventory 3006, billing 3007, analytics 3008. Base path `/api/v1/<name>`. Database `jayda_<name>`, role `svc_<name>`, shadow database `jayda_<name>_shadow`.
Ownership is in `.github/CODEOWNERS`. **Only change files inside the service folder you were asked to work in.**

## What the template already provides (reuse it, never rebuild it)
| Need | Use |
|---|---|
| Errors | Throw helpers from `src/common/errors/app.exception.ts`: `notFound`, `conflict(reason, msg)`, `businessRule(reason, msg)`, `validationFailed`, `forbidden`, `unauthenticated`. The global filter produces the one error body `{statusCode, code, reason, message, details, correlationId}`. Codes are listed in `docs/error-codes.md` |
| Auth | Global `AuthGuard`. Routes need a token unless `@Public()`. Add `@RequirePermission('service.resource.action')`. Read the user with `@CurrentUser()` |
| Dev token | `POST /<prefix>/dev/token` (only when NODE_ENV=development) |
| Validation | DTO classes with class-validator. The global ValidationPipe rejects unknown fields |
| Lists | `PaginationQueryDto` (`page`, `pageSize` max 100, `sort`), `toPage()`, `skipTake()` in `src/common/dto/pagination.dto.ts` |
| Transactions with audit and events | `prisma.$transaction(async (tx) => { ...; await writeAudit(tx, {...}); await writeOutbox(tx, {...}); })` from `src/common/events/transaction-helpers.ts` |
| Safe repeated POSTs | `IdempotencyService.execute({key, userId, operation, request}, async (tx) => ...)` and `@IdempotencyKey()` header decorator |
| Swagger errors | `@ApiStandardErrors(400, 401, 403, 404, 409, 422)` on every endpoint, plus summary, description, permission code, examples |
| Database | Inject `PrismaService` (global). No repository layer |
| Fake IDs | `src/common/seed-ids.ts` (same list as `docs/seed-identities.md`) |
| Pattern to copy | `src/modules/example/` (controller, service, DTO, spec). Delete it in a real service |

## Conventions (team contract)
- IDs are UUIDs (`@default(uuid(7))`, `@db.Uuid`). Timestamps are `timestamptz` UTC. Table and column names are snake_case via `@@map` / `@map`. JSON is camelCase. Money and quantities are **decimal strings**. Enum values are UPPER_SNAKE; use the values in `docs/enums.md` and **never invent values that file already defines**. Add new ones to it.
- Routes: plural kebab-case resources, correct HTTP status codes. Creating POSTs take an `Idempotency-Key` header. Updates take a `version` (`row_version` column) and return 409 `VERSION_STALE` on mismatch.
- References to another service are **plain UUID columns with no foreign key and no Prisma relation**. Never read another service's tables or call another service. Record every such column in `docs/reference-register.md`. Foreign keys only inside the service's own database.
- No hard deletes. Use status or `active`. Append-only tables (audit, ledgers, payments...) get a trigger blocking UPDATE/DELETE/TRUNCATE (see `prisma/sql/immutable-tables.sql`); corrections are new rows with `reversal_of`.
- Every important write also inserts an `audit_event` and an `outbox_event` **in the same transaction**. Event names come from `docs/event-catalogue.md`. Nothing publishes events yet.
- Business rules live in services, not controllers. Never return Prisma objects from controllers; return response classes.
- Never log or return patient data in errors. Seeds use synthetic data only.

## Prisma 7 specifics
- Generated client is in `src/generated/prisma` (git-ignored, created by `npm install` or `npm run prisma:generate`). Import from `../generated/prisma/client`.
- `prisma.config.ts` uses `DIRECT_URL` (CLI) and `SHADOW_DATABASE_URL`. The app uses `DATABASE_URL`.
- Create migrations with `npx prisma migrate dev --name <change>` and commit them. For triggers or SQL Prisma cannot express use `--create-only`, edit `migration.sql`, then run `migrate dev` again.
- **Never** use `prisma db push`. Never run migrations against the shared Neon database. Never edit tables by hand. If two branches add migrations, the second rebases and regenerates.
- Jest maps `./x.js` imports to `.ts` (see `jest.config.ts`) because Prisma's generated files use `.js` import paths.

## Commands (run inside a service folder)
`npm run start:dev` · `npm test` · `npm run test:e2e` · `npm run lint` · `npm run format` · `npm run prisma:migrate` · `npm run prisma:seed` · `npm run openapi:export` (commit `openapi.json`)

## How to add a feature (follow in order)
1. Branch `feat/<service>-<name>`.
2. Edit `prisma/schema.prisma` (check the tables in the team file, section E8) and create the migration.
3. Create `src/modules/<feature>/` with module, controller, service, `dto/`, and `<feature>.service.spec.ts`. Register the module in `app.module.ts`.
4. Document every endpoint in Swagger. Add unit tests for the success path, every business rule and every error case (mock `PrismaService`).
5. Add Postman requests with tests, run `npm run openapi:export`, then `npm run lint && npm test`.
6. Update `docs/reference-register.md` and `docs/enums.md` if needed. Open a pull request (the PR template has the checklist).

## Do not
Commit `.env` or secrets · put real patient data anywhere · disable authentication · add dependencies without a reason · edit another developer's service folder or the template · reformat unrelated files.
