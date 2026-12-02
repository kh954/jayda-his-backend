# The service template, explained (plain language)

Read this once to understand what is inside `service-template/` and why. Nobody needs to rebuild any of it.

## The life of one request

```
Browser / Postman
   │  POST /api/v1/inventory/example/echo   (with Authorization: Bearer <token>)
   ▼
1. request-id middleware     gives the request an id (X-Request-Id) so we can trace it in logs
2. AuthGuard                 reads the token, checks the signature, checks the permission code
3. ValidationPipe            checks the body against the DTO class; unknown fields are rejected
4. Controller method         thin: only receives the request and calls the service
5. Service                   business rules; database work inside ONE transaction (via PrismaService)
6. Exception filter          if anything threw, turns it into the one standard error body
7. Logging interceptor       writes one log line (method, url, status, time, request id)
   ▼
JSON response
```

## Folder by folder

| Folder / file | What it is | Why it exists |
|---|---|---|
| `src/config/env.validation.ts` | Lists every setting the service needs (port, database URL, secret...) and checks them at startup | A missing setting stops the app immediately with a clear message, instead of failing later in a strange way. It also refuses the fake dev secret in production |
| `src/prisma/` | `PrismaService`: the one object that talks to this service's database | Uses the standard PostgreSQL driver, so the same code runs on your laptop, Neon and the hospital server |
| `src/common/errors/` | `AppException` and helpers `notFound()`, `conflict()`, `businessRule()`... | Every service throws errors the same way, so the frontend can handle all of them the same way |
| `src/common/filters/` | Converts any error into `{statusCode, code, reason, message, details, correlationId}` | Team contract point 5. Also hides internal details of unexpected errors |
| `src/common/guards/` + `decorators/` | The global login/permission check. `@Public()`, `@RequirePermission('inventory.item.read')`, `@CurrentUser()` | Team contract point 6. Today it verifies a dev token; later only this file changes |
| `src/dev/` | `POST /dev/token` returns a test token | So nobody waits for the platform service. It only exists when `NODE_ENV=development` |
| `src/common/dto/pagination.dto.ts` | `page`, `pageSize` (max 100), `sort` | Same list style everywhere |
| `src/common/events/transaction-helpers.ts` | `writeAudit()` and `writeOutbox()` | Every important change must also write an audit row and an event row **in the same transaction** (so both happen, or neither does) |
| `src/common/idempotency/` | `IdempotencyService.execute()` | If a client repeats a POST with the same `Idempotency-Key` (bad network), the work is not done twice |
| `src/common/seed-ids.ts` | Fixed fake UUIDs | Same people and items in every service's seed, so services line up at integration |
| `src/health/` | `GET /health` | Shows the service and its database are alive |
| `src/modules/example/` | A tiny feature showing the style (DTO, controller, service, test) | **Copy the style, then delete it.** Real features live in `src/modules/<feature>/` |
| `src/setup-app.ts` | Global prefix, validation, CORS, Swagger | Shared by the real app, the tests and the OpenAPI export so they all behave the same |
| `prisma/schema.prisma` | Tables of this service (starts with the 4 standard ones) | One schema per service, one database per service |
| `prisma/sql/immutable-tables.sql` | Trigger that blocks UPDATE/DELETE/TRUNCATE | Audit and ledger rows must never be changed; corrections are new rows |
| `prisma/seed.ts` | Where fake data is inserted | Fake data only |
| `test/` and `*.spec.ts` | Tests | `*.spec.ts` = unit tests next to the code; `test/` = whole-app tests |

## Words you will see

- **DTO**: a class describing a request body, with rules (`@IsString()`, `@Min(1)`...).
- **Guard**: code that runs before the controller and can say "no" (401/403).
- **Migration**: a saved change to the database structure, committed to Git. Everyone gets the same database by applying the same migrations.
- **Outbox**: a table where we record "this happened" events in the same transaction as the change. Nothing reads it yet; integration will.
- **Idempotency**: doing the same request twice has the same effect as doing it once.
- **Soft reference**: a column holding another service's id, with no database foreign key.

## Decisions I made while building it (tell the mentor if you disagree)

1. **Prisma 7 everywhere** (client, CLI and adapter share one major version). Your first copy mixed 6 and 7, which would not work.
2. **Generated Prisma code goes to `src/generated/prisma`** (not committed). It is created by `npm install` (postinstall) or `npm run prisma:generate`.
3. **`oxlint` instead of ESLint** because that is what `nest new` generated. VS Code needs the "oxc" extension.
4. **Prisma connects lazily** (on the first query). That lets the OpenAPI export and the unit tests run without a database; `/health` reports the database state.
5. **Token check is HS256 with a shared dev secret** for now. It is a placeholder for the platform's real signature.
6. **Audit hash chain** is computed in `writeAudit()` from the previous row's hash. Two simultaneous writes can fork the chain; acceptable for this phase, revisit before production.
