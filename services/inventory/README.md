# inventory-service

Module 4 of the Jayda HIS backend: pharmacy and inventory. Port **3006**, base path **`/api/v1/inventory`**, database `jayda_inventory` (role `svc_inventory`).
Specification: `docs/inventory-spec.md`. Team rules: `AGENTS.md` and `docs/DEVELOPER_GUIDE.md` (they win over the spec).
Built from `service-template/`. Stack: NestJS 12, Prisma 7 (PostgreSQL), Swagger, Jest, Node 24.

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

## Run locally

Postgres runs from the repo's `docker-compose.yml`, and `scripts/create-local-databases.sql` creates the role and both databases.

```bash
cp .env.example .env            # then edit it (Windows PowerShell: Copy-Item .env.example .env)
npm install                     # also runs "prisma generate"
npx prisma migrate dev          # applies the committed migrations
npm run prisma:seed             # synthetic data; safe to run again
npm run start:dev
# http://localhost:3006/docs                       Swagger
# http://localhost:3006/api/v1/inventory/health    health (needs the database)
```

Test token: `POST /api/v1/inventory/dev/token` with `{"permissions":["inventory.item.read"]}`, then press **Authorize** in Swagger.

## Endpoints (phase 1: all 18 P1 endpoints)

All under `/api/v1/inventory`, bearer token required. Swagger at `/docs`, `openapi.json` committed. Demo: `postman/inventory-demo.postman_collection.json` (33 requests, run the folder in order, or `npx newman run postman/inventory-demo.postman_collection.json`). Concurrency check: `npm run concurrency:issue` (needs the service running).

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/items` | inventory.item.read | `q`, `category`, `familyId`, `controlled`, `active`, paging, `sort` |
| GET | `/items/{id}` | inventory.item.read | With family, active barcodes, active unit conversions |
| GET | `/items/by-barcode/{barcode}` | inventory.item.read | Exact match on an active barcode |
| POST | `/items` | inventory.item.write | Idempotency-Key. Code unique (409 DUPLICATE), triggers by category, tracking rules |
| PATCH | `/items/{id}` | inventory.item.write | `version` (409 VERSION_STALE). Code/baseUom locked once stock moved (422 ITEM_HAS_STOCK_MOVEMENTS) |
| GET | `/stores` | inventory.stock.read | `storeType`, `active`, paging |
| POST | `/stores` | inventory.store.write | Idempotency-Key. Name unique (409 DUPLICATE), parent must exist and be active |
| POST | `/goods-receipts` | inventory.receive | Idempotency-Key. RECEIPT ledger rows, StockReceived |
| GET | `/stock-balances` | inventory.stock.read | `storeId`, `itemId`, `category`, `nearExpiryDays` |
| GET | `/items/{id}/stock` | inventory.stock.read | Per store and per batch, total and usable |
| GET | `/batches` | inventory.stock.read | `itemId`, `storeId`, `expiringWithinDays`, `includeExpired`, paging |
| GET | `/batch-suggestions` | inventory.stock.read | `itemId`, `storeId`, `qty`. FEFO pick, changes nothing |
| GET | `/stock-ledger` | inventory.stock.read | `storeId`, `itemId`, `batchId`, `reason`, `refId`, `from`, `to`, paging |
| POST | `/stock-adjustments` | inventory.stock.adjust | Idempotency-Key. ADJUST row, mandatory reason note, witness for controlled, never below zero |
| POST | `/dispense-vouchers` | inventory.dispense.create | Idempotency-Key. DRAFT, number DV-nnnnnn |
| GET | `/dispense-vouchers/{id}` | inventory.dispense.create | Lines with the batches picked (from the ledger), `reversed` after a cancel |
| POST | `/dispense-vouchers/{id}/issue` | inventory.dispense.issue | Idempotency-Key, `version`, `witnessStaffId`. 200. DISPENSE ledger rows, ItemDispensed |
| POST | `/dispense-vouchers/{id}/cancel` | inventory.dispense.issue | `version`, `reason`, `witnessStaffId`. 200. DRAFT -> CANCELLED; ISSUED -> reversal rows, then CANCELLED. No event yet |

Code layout: `src/modules/stock/` holds the shared `StockService` (`balances()` one GROUP BY over the ledger, `pickFefo()`, `lockBatches()`, plus item stock, batches and batch suggestions), the number sequence helper and the stock read endpoints. Feature modules: `items`, `stores`, `goods-receipts`, `stock-adjustments`, `dispense-vouchers`. Scripts: `src/scripts/concurrency-issue.ts`.

## Migrations

| Migration | What it does |
|---|---|
| `..._init`, `..._block_updates_on_audit_event` | From the template: standard tables, `prevent_modification()` and the `audit_event` triggers |
| `..._init_inventory` | Inventory phase 1 tables and enums |
| `..._ledger_immutable` | `stock_ledger` and `controlled_drug_log` are append-only (UPDATE, DELETE, TRUNCATE blocked); `CHECK (qty_delta <> 0)` |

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

## Decisions

The decisions that matter outside this service (ledger reasons, cancel reversal, DEFAULT batch, append-only controlled log, precision, picks per line, `deduct_trigger` in phase 2, cost, `BATCH_EXPIRY_MISMATCH`, negative stock) are kept in one place: **[Decisions log in `docs/inventory-spec.md`](../../docs/inventory-spec.md#10-decisions-log)**, with a section "For billing-service". Add new ones there, not here.

### Implementation notes (this service only)

1. **No hard deletes**: `item_barcode` and `unit_conversion` have an `active` flag, so removing a barcode or replacing conversions keeps the old rows.
2. **The ledger's unique key `(ref_type, ref_id, reason, item_id, batch_id)` has no store.** A source document must belong to one store; documents that touch two stores (transfers) use different reasons per side.
3. **Seed opening stock** uses reason `OPENING_BALANCE`, one `ref_id` per store. Seed batch expiry dates are relative to the day the seed runs and are refreshed on every run, so the expired and near-expiry cases stay valid.
4. **Issue locking**: the voucher row is locked first (`FOR UPDATE`), then every candidate batch of the voucher's items in that store, in batch id order, and the balances are summed again under the lock. Every future writer that takes stock out (adjustments, transfers, usage) must lock the batch rows the same way (`StockService.lockBatches`).
5. **FEFO**: expired batches (`expiry_date < today`, UTC) are skipped; batches with an expiry come first by date; batches without expiry (DEFAULT) last. `BATCH_EXPIRED` only when the usable stock is 0 and expired stock exists; otherwise `INSUFFICIENT_STOCK` (with `requestedQty` and `availableQty` in `details`).
6. **Goods receipts**: each ledger row references its receipt line (`ref_type = 'goods_receipt_line'`), so one receipt can contain the same item and batch twice. An item needs a batch number when it requires a batch **or** an expiry. Items that track no batch must not send `batchNo`/`expiryDate` (400) and go to their `DEFAULT` batch. A batch that is already expired is refused (422 `BATCH_EXPIRED`). Controlled items need `witnessStaffId` (422 `CONTROLLED_WITNESS_REQUIRED`) and get a `controlled_drug_log` row, like issue.
7. **Every creating POST requires `Idempotency-Key`** (AGENTS.md), also `POST /dispense-vouchers` where the spec does not mark it. Without it: 400.
8. **Issuer**: `dispense_voucher.issued_by` is the token's `staffId` (ref platform.staff). A token without a staffId cannot issue (403).
9. **No outbox event for a DRAFT voucher** (none in the event catalogue); creation writes an audit row only.
10. **Batch suggestions** run the same `pickFefo()` as issue on the current balances but take no lock, so the real issue can pick differently if stock moved in between. Not enough stock gives the same 422 as issue.
11. **`GET /batches`** without `storeId` lists every batch (the batch master) with its balance in all stores, zero included; with `storeId` only batches held in that store. Expired batches are hidden unless `includeExpired=true`.
12. **Expiry comparisons use the app's UTC date** (`todayUtc()`), passed into SQL, not the database's `CURRENT_DATE`, so FEFO, balances and batch lists agree on what "expired" means.
13. **Cancel takes no Idempotency-Key**: it is not a creating POST, and repeating it is already safe (the second call gets 409 VERSION_STALE or 422 INVALID_STATE, and `reversal_of` is unique).
14. **Stores**: names are unique ignoring case (checked in the service; the table has no unique index).
15. **Item PATCH** compares sent values with stored ones and changes only the differing fields; the update has `row_version` in its WHERE, so a concurrent update loses with 409 instead of overwriting.
16. **Concurrency script** (`npm run concurrency:issue`): sets the cannula in the pharmacy to exactly 1 (stock adjustment), creates two vouchers for 1 each, issues both at the same time, prints the winner and the final balance (must be 0), then cancels the winner so the stock is back to 1 (`--keep` to skip). Exit code 0 on success.

## Rules (short version)
Never commit `.env`. Never `prisma db push` on a shared database. Cross-service references are plain UUID columns (no foreign key) and go in `docs/reference-register.md`. Errors: throw the helpers from `app.exception.ts`. Full rules: `docs/DEVELOPER_GUIDE.md`.

Needs **Node 24** (`.nvmrc`). Jest cannot load Nest 12 on older Node versions.
