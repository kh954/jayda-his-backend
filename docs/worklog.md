# Work log

## 2026-12-06 · inventory-service block 0 (scaffold, schema, migrations, seed)
Branch `feat/inventory-scaffold` (not committed).
- Copied `service-template/` to `services/inventory/`, renamed to `inventory-service` (package, lockfile, README, `.env.example`, seed, e2e label). Local `.env` for port 3006 / `jayda_inventory` (git-ignored). The API prefix is read from config in `setup-app.ts`.
- Schema: template tables plus 14 P1 tables (item_family, item, item_barcode, unit_conversion, store, supplier, batch, goods_receipt, goods_receipt_line, stock_ledger, dispense_voucher, dispense_line, controlled_drug_log, number_sequence). New enums ItemCategory, DispenseVoucherStatus.
- Migrations `init_inventory` and `ledger_immutable` (append-only triggers on stock_ledger and controlled_drug_log, CHECK qty_delta <> 0).
- Seed: 4 items, 3 stores, 6 batches (expired, expiring in 20 days, cannula DEFAULT batch with 1 unit in the pharmacy, controlled fentanyl), stock as OPENING_BALANCE ledger rows, one DRAFT voucher. Idempotent.
- Decisions: reversal on cancel = DISPENSE plus `ref_type 'dispense_voucher_cancel'` plus reversal_of (no new enum value); ADJUST (not ADJUSTMENT); stock_ledger.batch_id NOT NULL with a DEFAULT batch per non-batch item; precision 14,3 / 14,4 / 14,6. Recorded in `services/inventory/README.md`, `docs/inventory-spec.md`, `docs/enums.md`, `docs/reference-register.md`.

## 2026-12-06 · inventory-service block 1 (9 endpoints, end-to-end demo)
Branch `feat/inventory-scaffold` (not committed).
- Endpoints: GET /items, GET /items/{id}, GET /stores, POST /goods-receipts, GET /stock-balances, GET /stock-ledger, POST /dispense-vouchers, GET /dispense-vouchers/{id}, POST /dispense-vouchers/{id}/issue. Swagger on all of them, `openapi.json` exported.
- `StockService`: balances() (one GROUP BY over stock_ledger), pickFefo(), lockBatches() (FOR UPDATE in id order). Number sequence helper.
- Goods receipt and issue in one transaction through IdempotencyService: ledger rows, controlled_drug_log, audit, outbox (StockReceived, ItemDispensed), row_version.
- Jest: 4 issue tests (success, insufficient stock, controlled without witness, same key twice). Removed the template example module; e2e now uses real routes.
- Postman `services/inventory/postman/inventory-demo.postman_collection.json` (18 requests): Newman run 2 times, 18/18 requests, 19/19 assertions passed.
- New error reason BATCH_EXPIRY_MISMATCH in `docs/error-codes.md`. Decisions 10–17 in the service README (deduct_trigger is a phase-2 rule).

## 2026-12-06 · inventory decisions log (docs only)
- `docs/inventory-spec.md`: new section 10 "Decisions log" (10 decisions: date, decision, reason, services affected) and "For billing-service" (precision, picks per line, cost, StockReceived and ItemDispensed payloads).
- OPEN, proposed: event `DispenseVoucherCancelled` for cancelling an ISSUED voucher (none in `docs/event-catalogue.md`). To confirm with Basel (billing) and Khaled (catalogue owner).
- `services/inventory/README.md`: Decisions now link to the log; only service-internal implementation notes stay there.

## 2026-12-06 · inventory-service block 2 (remaining 9 P1 endpoints)
- Endpoints: POST /items, PATCH /items/{id}, GET /items/by-barcode/{barcode}, POST /stores, GET /items/{id}/stock, GET /batches, GET /batch-suggestions, POST /stock-adjustments, POST /dispense-vouchers/{id}/cancel. All 18 P1 endpoints done; `openapi.json` re-exported.
- Jest 28/28 (new: duplicate code, stale version, code change with stock, adjustment below zero, cancel of an issued voucher restores the balance, DRAFT cancel). e2e 6/6, lint clean.
- `src/scripts/concurrency-issue.ts` (`npm run concurrency:issue`): run twice, PASS both times (one 200, one 422 INSUFFICIENT_STOCK, final balance 0, then restored).
- Postman demo extended to 33 requests; Newman run twice: 33/33 requests, 34/34 assertions.
- Docs: error reason ITEM_HAS_STOCK_MOVEMENTS; decisions log rows 11-14 (11 replaces the ref_id of #2: reversal ref_id = line id); README endpoints and implementation notes.
