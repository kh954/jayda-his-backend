# Jayda HIS Backend: Developer Guide (for every developer after the first)

**Start here. Read sections 1 to 8 before you write any code, and keep section 10 open while you work.**
**Do not start until the first developer has announced "template ready" (see the checklist in section 6).**

**Read this before you write any code.** It turns the team's final decisions (Part E, 1 Dec 2026) into steps you can follow. If this guide and Part E disagree, Part E wins, and please tell the guide's owner so it gets fixed.

**Scope of this phase:** each service works alone, with its own database, fully working REST endpoints, Swagger docs, Postman tests and Jest tests. Services do **not** talk to each other yet. The frontend, BFF/gateway and messaging come later and are decided with the mentor.

---

## 1. The big picture in plain words

| Word | What it means here |
|---|---|
| **Microservice** | A small separate backend app. We have 8: platform, access, outpatient, clinical, fertility, inventory, billing, analytics |
| **Database per service** | Every service has its own PostgreSQL database. A service can **never** read another service's tables |
| **NestJS** | The framework we write the backend in (TypeScript). It gives structure: modules, controllers, services |
| **Prisma** | The tool that talks to PostgreSQL. You describe tables in `schema.prisma`, Prisma creates the tables (a *migration*) and gives you typed code to query them |
| **Migration** | A saved SQL change to the database structure. Migrations live in Git, so everyone builds the same database |
| **REST API** | URLs like `GET /api/v1/inventory/items` that the frontend calls |
| **Swagger (OpenAPI)** | Auto-generated web page (`/docs`) that documents every endpoint. The frontend team reads it |
| **Postman** | App to call and test every endpoint |
| **Jest** | Tool for unit tests: tests for one service, with no real database |
| **Neon** | Free cloud PostgreSQL. Used **only for demos, with fake data** |
| **Seed** | A script that inserts fake (synthetic) data so endpoints return something |
| **DTO** | A class that describes and validates what a request body looks like |

**Where data lives**
- Your laptop: local PostgreSQL (daily work).
- Neon: demos and sharing, **synthetic data only**.
- Final deployment: PostgreSQL on the hospital server. Real patient data lives only there.

> Never put real patient data anywhere except the hospital server. Never.

---

## 2. Everything is decided for this phase

These choices are **final for this phase**. Don't change them on your own. If you think one is wrong, tell the team first.

| Area | Decision |
|---|---|
| Databases | **One PostgreSQL database per service**, one Prisma schema and one migration history per service |
| Where you work | **Local PostgreSQL in Docker** on your laptop. Your own databases only |
| Neon (cloud) | Only for demos, fake data, and only the one who owns the Neon project publishes to it. **Nobody runs migrations against a shared Neon database by hand** |
| Repository | **One repo, one folder per service** (`services/<name>/`). Work in your own folders only |
| Where services run | On your laptop, on the port in the table below |
| Auth in this phase | Shared **dev token** (section 8, point 6) so nobody waits for the platform service |
| Inventory defaults | Negative stock **not allowed**. Cost = **last received cost** (section 12) |

> **A note on the shared Neon database from WhatsApp.** One database with one login for everyone does not work with this design: eight services each have their own migration history and would overwrite each other. Do not run `prisma migrate` against it. Keep your local databases. Also never paste passwords in chat; if one was shared, ask for it to be changed.

**Still open and NOT your problem now** (decided later with the mentor): BFF and gateway, how services talk to each other, the analytics data feed, the final token claims and permission codes.

### Who owns what

| Developer | GitHub | Services (folders under `services/`) |
|---|---|---|
| Khaled (first developer, owns the template and `docs/`) | @kh954 | access (patient-access), fertility |
| Yehia | @yehiaazakariaa | outpatient, platform |
| Bekhit | @be5o | clinical, inventory |
| Basel | @basel118200 | billing, analytics |

Work only inside your own folders. Ask the owner before touching someone else's folder.

### Services, databases, ports, paths

| Service | Database | DB role | Port | Base path |
|---|---|---|---|---|
| platform-service | `jayda_platform` | `svc_platform` | 3001 | `/api/v1/platform` |
| patient-access-service | `jayda_access` | `svc_access` | 3002 | `/api/v1/access` |
| outpatient-service | `jayda_outpatient` | `svc_outpatient` | 3003 | `/api/v1/outpatient` |
| clinical-service | `jayda_clinical` | `svc_clinical` | 3004 | `/api/v1/clinical` |
| fertility-service | `jayda_fertility` | `svc_fertility` | 3005 | `/api/v1/fertility` |
| inventory-service | `jayda_inventory` | `svc_inventory` | 3006 | `/api/v1/inventory` |
| billing-service | `jayda_billing` | `svc_billing` | 3007 | `/api/v1/billing` |
| analytics-service | `jayda_analytics` | `svc_analytics` | 3008 | `/api/v1/analytics` |

Each database also has a shadow database `jayda_<name>_shadow`, used only by `prisma migrate dev`.

---

## 3. One-time setup on your machine

Install:
1. **Node.js 24** (see `.nvmrc`). Older versions cannot run the tests, because Nest 12 and Jest need Node 24.
2. **Git**.
3. **VS Code** with the extensions oxc (the linter is oxlint, not ESLint), Prettier, Prisma (the repo's `.vscode/extensions.json` will suggest them).
4. **PostgreSQL**, same major version for everyone. Easiest: Docker (below). Or a normal local install.
5. **Postman**.
6. A **password manager** for connection strings and passwords. Never share secrets through Git or chat.

### PostgreSQL with Docker (recommended, same for everybody)

Create `docker-compose.yml` in the repo root:

```yaml
services:
  postgres:
    image: postgres:17        # team: agree on ONE major version
    container_name: jayda-postgres
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: change-me-locally
    ports:
      - "5432:5432"
    volumes:
      - jayda-pgdata:/var/lib/postgresql/data
volumes:
  jayda-pgdata:
```

Start it: `docker compose up -d`. Stop it: `docker compose stop`.

### Create the databases for the services you own

`scripts/create-local-databases.sql` (one block per service, example for inventory):

```sql
CREATE ROLE svc_inventory LOGIN PASSWORD 'local-dev-password' CREATEDB;
CREATE DATABASE jayda_inventory        OWNER svc_inventory;
CREATE DATABASE jayda_inventory_shadow OWNER svc_inventory;
```

Run it as the `postgres` user, for example:
`docker exec -i jayda-postgres psql -U postgres < scripts/create-local-databases.sql`

Local passwords are throwaway. They must never be reused for Neon or the hospital.

---

## 4. Environment variables (every service)

`.env.example` is committed. `.env` is **never** committed (it is in `.gitignore`).

```env
NODE_ENV=development
PORT=3006                       # your service's port
DATABASE_URL=postgresql://svc_inventory:local-dev-password@localhost:5432/jayda_inventory
DIRECT_URL=postgresql://svc_inventory:local-dev-password@localhost:5432/jayda_inventory
SHADOW_DATABASE_URL=postgresql://svc_inventory:local-dev-password@localhost:5432/jayda_inventory_shadow
JWT_SECRET=dev-only-fake-secret-not-for-real-use   # same fake value as the template. Dev token only (section 8)
CORS_ORIGIN=http://localhost:5173
```

- `DATABASE_URL`: used by the running app (on Neon this can be the pooled string).
- `DIRECT_URL`: used by the Prisma command line (must be the direct string on Neon).
- `SHADOW_DATABASE_URL`: used only by `prisma migrate dev`.
- Config is validated at startup. If a variable is missing the app refuses to start. This is intentional.

For a Neon demo, keep a separate `.env.neon` (also never committed).

---

## 5. Folder structure

### Repository (decided)

```
jayda-his-backend/
  services/
    platform/  access/  outpatient/  clinical/  fertility/  inventory/  billing/  analytics/
  service-template/        copy this to start any service
  docs/                    team contract, error codes, event catalogue, reference register
  scripts/                 create-local-databases.sql, helpers
  .github/                 CODEOWNERS, pull request template, workflows
  docker-compose.yml
  README.md
```

**Stay inside your own `services/<name>/` folder.** Changes to `docs/`, `service-template/` or anyone else's folder go in their own small pull request.

### Inside every service (identical in all 8)

```
<service>/
  prisma/            schema.prisma, migrations/, seed.ts
  prisma.config.ts
  src/
    main.ts          global prefix, validation pipe, Swagger
    app.module.ts
    config/          typed, validated environment
    common/          middleware/ guards/ interceptors/ filters/ pipes/ decorators/ dto/ errors/
    prisma/          PrismaModule (global) + PrismaService
    health/          GET /health
    modules/<feature>/
      <feature>.module.ts
      <feature>.controller.ts
      <feature>.service.ts
      <feature>.service.spec.ts     (Jest, beside the code)
      dto/   entities/
  test/              end-to-end tests (later)
  postman/           collection + environments
  .env.example   openapi.json   README.md
```

### Where things go in NestJS

| You want to… | You write… |
|---|---|
| Define a URL | A method in `*.controller.ts` with `@Get()`, `@Post()`… There is **no routes file**; Swagger is your route map |
| Write business logic | `*.service.ts` with `@Injectable()`. Injected in the constructor, never `new`'d |
| Query the database | Inject `PrismaService` into the service. No repository layer |
| Validate a request body | A DTO class with `class-validator` decorators |
| Check login/permission | A **guard**, not middleware |
| Log or reshape responses | An **interceptor** |
| Format errors | An exception **filter** |
| Return data | A response class. **Never return Prisma objects directly** |

Rules: a provider must be exported by its module before another module can use it. `PrismaModule` is global. Avoid circular imports.

---

## 6. Starting your service from the template

The first developer builds `service-template/` and posts "template ready". **Template ready means:** it was copied once by someone else, `npm run start:dev` works, `/docs` opens, `/api/v1/<name>/health` answers, `npm test` passes, and the README explains what to rename.

```bash
git checkout main && git pull
git checkout -b chore/<service>-create
# copy from a FRESH clone, or copy without node_modules and .env:
cp -r service-template services/<name>      # then delete services/<name>/node_modules and services/<name>/.env if they were copied
cd services/<name>
```

Rename: `name` in `package.json`, `PORT` and database names in `.env.example`, the global prefix in `main.ts`, the README title. Then:

```bash
cp .env.example .env        # fill in your local values
npm install
npx prisma migrate dev --name init
npx prisma db seed
npm run start:dev
```

Check: `http://localhost:<port>/docs` opens and `http://localhost:<port>/api/v1/<name>/health` answers. Commit, open a pull request, and only then start your first feature.

If the template has a problem, **don't fix it only in your copy.** Tell the first developer so it is fixed in the template for everyone.

## 7. Daily workflow (follow this loop for every feature)

1. **Update**: `git checkout main && git pull`, then `git checkout -b feat/<service>-<short-name>`.
2. **Design the endpoint first** (one short paragraph in the PR: purpose, permission code, body, rules, errors).
3. **Change the schema** if needed in `prisma/schema.prisma`, then:
   ```bash
   npx prisma migrate dev --name <what_changed>
   ```
   Commit the new migration folder. Never edit the database by hand.
4. **Write the code**: DTO, controller method, service method. Business logic in the service, not the controller.
5. **Document it in Swagger**: summary, description, permission code, examples, every error response, the `Idempotency-Key` header if needed.
6. **Write Jest tests** beside the service (`*.spec.ts`): the success path, each business rule, each error case. Mock `PrismaService`.
7. **Try it in Postman**: saved request with an example body, plus tests for status code and response shape.
8. **Export OpenAPI**: `npm run openapi:export`, commit the updated `openapi.json`.
9. **Check**: `npm run lint && npm test`.
10. **Pull request**: one reviewer, fill the PR template, link the endpoint. Do not merge your own PR without review.

**Commit messages:** short and clear, e.g. `feat(inventory): add goods receipt endpoint`.

**Migrations rule:** only one person creates a migration per change. If two branches both add migrations, the second one rebases and regenerates before merging.

---

## 8. The team contract (everyone follows these 15 points)

1. **Names, ports, paths**: as in section 2. Every route starts with `/api/v1/<service>`.
2. **Identifiers**: UUIDs everywhere, generated the same way in every service.
3. **Cross-service references**: a plain `xxxId` UUID column with **no foreign key**. Never copy another service's table. Write every such column in `docs/reference-register.md`. Foreign keys exist only inside your own service.
4. **REST conventions**: plural kebab-case resources (`/dispense-vouchers`), correct HTTP status codes, `page` and `pageSize` (default 20, max 100), `sort` and filter query params, camelCase JSON, ISO 8601 UTC dates, money and quantities as **decimal strings**, UPPER_SNAKE enum values.
5. **One error body**: HTTP status, stable `code`, `message`, `details`, `correlationId`. Codes: `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_FAILED`, `NOT_FOUND`, `CONFLICT`, `BUSINESS_RULE`, `INTERNAL`, with an optional `reason` (e.g. `INSUFFICIENT_STOCK`).
6. **Auth**: platform issues a signed token with claims `sub`, `staffId`, `roles`, `permissions`, `exp`. Permission codes look like `inventory.item.read`. Your service has a guard that verifies the token and a **development-only** way to get a test token. Authentication is never disabled in a deployed environment. (Final claims and codes are still to be confirmed with the platform owner.)
7. **Idempotency and concurrency**: creating POSTs accept an `Idempotency-Key` header (stored in `idempotency_key`). Updates use a `version` field and return 409 on mismatch.
8. **Tracing**: accept or generate `X-Request-Id`, and log it.
9. **Events prepared, not wired**: every service has `outbox_event` and `inbox_event`. When data changes, write an outbox row **in the same transaction**. Nothing publishes it yet.
10. **Shared seed identities**: use the team's fixed list of UUIDs (patients, staff, items, rooms, clinics) in your seed, so services line up later.
11. **Swagger**: tags, bearer auth, examples, declared errors on every endpoint, at `/docs`, plus a committed `openapi.json`.
12. **Postman**: one collection per service imported from `openapi.json`; environments `local`, `cloud-test`, `demo` with `baseUrl` and `token`.
13. **Shared code**: copy the template. Don't build a shared package unless copies start drifting.
14. **Jest**: `*.spec.ts` beside the file, `PrismaService` mocked, rules and errors tested.
15. **VS Code and Git**: commit `.vscode/` settings (format on save), branch naming `feat|fix|chore/<service>-<name>`, one review per PR, secrets never committed.

---

### Base conventions for every table (from the architecture plan)

- Primary keys are **time-ordered UUIDs** (UUIDv7 if the library is available, otherwise the one the template uses; everyone uses the same).
- Dates and times are `timestamptz`, stored in UTC. Flexible payloads use `jsonb`.
- Text columns holding Arabic work with a normal UTF-8 database. Keep `search_name`-style columns where the schema lists them.
- Mutable business rows have `created_at`, `updated_at` and a `row_version` integer (the `version` field in the API).
- Rows are **never hard-deleted**. Use a status or `active` flag. Ledger and financial rows are never edited; corrections are new rows with `reversal_of`.
- Migrated legacy rows (for the migration tool) carry `source_type` (NATIVE or MIGRATED), `source_doc_ref`, `external_id` and `verified_by` where the schema says so.
- Enums are defined per service, UPPER_SNAKE values. Add an index on every foreign key and on every column you filter or sort by.

### Dev token (this phase)

Until the platform service issues real tokens, every service uses the same temporary arrangement, so the guard code is the same everywhere:

- Token is a JWT with claims `sub`, `staffId`, `roles`, `permissions`, `exp`.
- `.env.example` has a shared **development-only** secret `JWT_SECRET`. It is a fake value, never used in a real deployment.
- When `NODE_ENV=development`, `POST /api/v1/<service>/dev/token` returns a token with the permissions you ask for (using the seed identities). This route **does not exist** in any other environment.
- Every other route needs `Authorization: Bearer <token>` and a permission code, checked by the guard.
- Later the guard switches to verifying the platform's signature. Only the guard changes, not your endpoints.

## 9. Prisma rules (read once, avoid pain)

- Every migration is committed. Migrations in Git are the source of truth.
- **Never** run `prisma db push` on a shared database (Neon). Never edit tables by hand.
- Seed data is synthetic only.
- Tables that must never change after insert (`audit_event`, and in inventory `stock_ledger`, in billing `charge`/`payment`/`refund`, etc.): create the migration with `--create-only`, then add a trigger in SQL that rejects UPDATE and DELETE:
  ```bash
  npx prisma migrate dev --create-only --name block_updates_on_ledger
  # now edit the generated migration.sql and add the trigger SQL, then:
  npx prisma migrate dev
  ```
  Corrections are **new rows** with `reversal_of`. No hard deletes anywhere.
- Don't use Prisma's multi-schema (`@@schema`) feature. Each database is its own world.
- Commands you will use: `prisma migrate dev --name x`, `prisma migrate deploy`, `prisma generate`, `prisma db seed`, `prisma studio` (browse data).

### Neon (demo) in short
Only used for demos, with fake data, and **not** by developers for daily work.
- Create each role and database with **SQL** (not the Neon console), otherwise every role can read every database. Use the SQL in E3.3 of the team file and check Neon's current docs first.
- Run `prisma migrate deploy` and the seed against Neon using `.env.neon` and the **direct** connection string. Runtime may use the pooled string.
- Neon sleeps when idle, so the first request is slow. That is normal.

---

## 10. Definition of done: one endpoint

An endpoint is finished only when **all** are true:

- [ ] Route follows the conventions (plural kebab-case, right status codes)
- [ ] DTO validates input; response class is returned (not a Prisma object)
- [ ] Guard checks the token and the permission code
- [ ] Business rules in the service; multi-step writes in **one transaction**
- [ ] Writes also insert an `audit_event` and an `outbox_event` where the contract requires
- [ ] Creating POSTs honour `Idempotency-Key`; updates honour `version` (409 on mismatch)
- [ ] Errors use the single error body with a stable `code`/`reason`
- [ ] Swagger: summary, description, permission, examples, all error responses
- [ ] Jest tests: success, each rule, each error case
- [ ] Postman request + tests saved; `openapi.json` re-exported
- [ ] Lint and tests pass; PR reviewed

---

## 11. Do and don't

**Do**
- Keep each service runnable alone with only its own database.
- Accept cross-service IDs as given (they are just UUIDs now). Test with the shared seed IDs.
- Ask when unsure about a rule; write the answer into `docs/`.

**Don't**
- Don't add a foreign key to another service's table, or query another service's database.
- Don't call another service over HTTP yet (integration phase).
- Don't hard-delete rows or update immutable tables.
- Don't commit `.env`, passwords or connection strings.
- Don't turn authentication off "just for now" in anything deployed.
- Don't put real patient data in Neon or in seeds.

---

## 12. Defaults while a rule is still open

- **Inventory:** negative stock is **not allowed** (dispensing fails with `INSUFFICIENT_STOCK`). Unit cost is the **last received cost**. Recalled batches are out of scope for this phase.
- **Clinical:** `patient_item_usage` is built as in the plan. The three proposed extra columns (store, batch, witness) are added **only after** the clinical owner confirms.
- When you need a rule nobody wrote down: pick the simplest safe behaviour, write it in your service README under "Decisions", and tell the group.

## 13. Suggested order for a first service (written for inventory-service; adapt it to yours)

Each step is one small PR with its Swagger, Postman and Jest.

1. Create from the template: health endpoint, Swagger, Prisma connected to the local DB.
2. Read-only stores and items (list, by id, by code, by barcode) with seed data.
3. Token guard + permission checks, with a dev test token.
4. Create and update items (validation, `version` rule).
5. `POST /goods-receipts`: first real transaction and ledger write.
6. Stock balance and ledger queries.
7. `POST /dispense-vouchers/{id}/issue`: first-expiring batch logic, row lock, idempotency (worked example in E9 of the team file).
8. Requisitions, then stock counts.
9. Kits, then purchase orders.
10. Internal integration endpoints and outbox events.

Your service's tables are listed in section E8 of the team file (database `jayda_<name>`).

---

## 14. Troubleshooting

| Problem | Likely fix |
|---|---|
| App won't start, complains about config | A variable is missing in `.env`. Compare with `.env.example` |
| `prisma migrate dev` fails on shadow DB | Check `SHADOW_DATABASE_URL` and that the role may create databases |
| Migration works on Neon locally but fails | You used the pooled string for CLI. Use `DIRECT_URL` |
| "Cannot find module @prisma/client" | Run `npx prisma generate` |
| Port already in use | Another service uses it. Check the port table |
| Merge conflict in `migrations/` | Rebase, delete your migration folder, regenerate it |
| 401 in Swagger | Press Authorize and paste a dev test token |

---

## 15. Bring to the next mentor meeting

1. Confirm the choices in section 2 (local database, one repo with folders, services on laptops).
2. Final token claims and permission codes (with the platform owner).
3. `patient_item_usage` extra columns with the clinical owner.
4. Later: BFF and gateway, message transport between services, analytics feed.

## 16. Shared documents (in `docs/`)

`enums.md` (allowed values per column, from the architecture PDF: **never invent values it already defines**), `seed-identities.md` (fixed fake UUIDs for seeds), `error-codes.md`, `event-catalogue.md`, `reference-register.md` (add a row for every cross-service ID column you create, in the same pull request). If you find something wrong or missing in one of them, make a small pull request and tell the first developer.

*Keep this guide in `docs/DEVELOPER_GUIDE.md`. Last updated: 2 Dec 2026.*
