# inventory-service specification

Module 4, Pharmacy and Inventory. Database `jayda_inventory`, port 3006, base path `/api/v1/inventory`, role `svc_inventory`.

**Order of authority:** `AGENTS.md` and `docs/DEVELOPER_GUIDE.md` win over this file. This file only adds what is specific to inventory. If it conflicts with the guide, fix this file.

## 1. Scope

- **Owns:** every table in section 3.
- **Does not do:** record items used on a patient (clinical-service), prices, charges and supplier payments (billing-service). Billing will read dispense data and item cost through internal endpoints later.
- **Phase 1 (3 days):** the 18 endpoints marked **P1** in section 4. Item families and suppliers are **seeded** in phase 1 (no endpoints). Everything else is backlog.
- **Defaults while rules are open (guide section 12):** negative stock is **not allowed** (dispensing fails with `INSUFFICIENT_STOCK`). Unit cost is the **last received cost**. Recalled batches are out of scope.

## 2. Permissions

| Permission | Typical roles |
|---|---|
| `inventory.item.read`, `inventory.kit.read`, `inventory.stock.read` | Nurse, anesthetist, doctor, pharmacist, store keeper, manager |
| `inventory.item.write`, `inventory.kit.write`, `inventory.store.write` | Pharmacist, admin |
| `inventory.dispense.create`, `inventory.dispense.issue`, `inventory.dispense.receive` | Create and issue: pharmacist. Receive: nurse |
| `inventory.requisition.create`, `.receive`, `.approve`, `.issue` | Nurse and pharmacist create and receive. Pharmacy manager approves. Pharmacist issues |
| `inventory.purchase.read`, `inventory.purchase.write`, `inventory.receive` | Store keeper, pharmacy manager |
| `inventory.stock.adjust`, `inventory.count.manage`, `inventory.count.post` | Store keeper counts. Pharmacy manager posts and adjusts |
| `inventory.controlled.read`, `inventory.dashboard.read` | Pharmacy manager, auditor, manager |

Final permission codes are still to be confirmed with the platform owner. Use these now. Get a test token from `POST /api/v1/inventory/dev/token` with the permissions you want to try.

## 3. Schema

Standard tables from the template: `audit_event`, `outbox_event`, `inbox_event`, `idempotency_key`. **Base columns follow the guide:** editable tables have `id, created_at, updated_at, row_version`. Immutable tables have `id, created_at`. Add `created_by` or `updated_by` only where a table needs them, since the audit event records who did every important write. `(ref service.table)` means a plain UUID column with no foreign key, listed in `docs/reference-register.md`.

| Table | Columns and notes |
|---|---|
| `item_family` | id, name_ar, name_en |
| `item` | id, code (unique), legacy_code, family_id, name_ar, name_en, generic_name, category, strength, size_spec, base_uom, controlled, requires_batch, requires_expiry, deduct_trigger, bill_trigger, active. Triggers say which event deducts stock and which bills it, so nothing is counted twice |
| `item_barcode` | id, item_id, barcode (unique), active. No hard deletes: removing a barcode sets active = false |
| `unit_conversion` | id, item_id, from_uom, to_uom, factor, active. Replacing the list sets the old rows active = false |
| `store` | id, name, store_type, parent_store_id, active |
| `batch` | id, item_id, batch_no, expiry_date, supplier_id (nullable), unit_cost (first receipt), received_at. Unique (item_id, batch_no). Items that do not require a batch use **one default batch per item** (`batch_no = 'DEFAULT'`, no expiry), created on first receipt and reused |
| `stock_ledger` (immutable) | id, store_id, item_id, batch_id (**NOT NULL**), qty_delta (CHECK <> 0), reason, ref_type, ref_id, unit_cost, event_at, entered_by (ref platform.user_account), note (e.g. the adjustment's reason note), reversal_of (unique: a row is reversed only once). Unique (ref_type, ref_id, reason, item_id, batch_id). `batch_id` is NOT NULL because Postgres treats NULLs as distinct, so a NULL batch would let the unique key accept duplicates. The key has no store: a source document belongs to one store |
| `stock_balance` (view) | Derived: sum of `qty_delta` per store, item and batch. **Stock is never edited, only added to the ledger** |
| `reorder_rule` | id, store_id, item_id, min_qty, max_qty |
| `kit`, `kit_line` | kit (id, code, name_ar, name_en, procedure_tag, version, active). line (kit_id, item_id or family_id, qty, size_default, optional) |
| `requisition`, `requisition_line` | requisition (id, from_store_id, to_store_id, requested_by, approved_by, received_by, status). line (requisition_id, item_id, qty) |
| `dispense_voucher` | id, voucher_no, patient_id (ref access.patient), patient_name and patient_mrn (snapshot), visit_id (ref access.visit), store_id, status, issued_by (ref platform.staff), issued_at, received_by (ref platform.staff), received_at, cancelled_by (ref platform.user_account), cancelled_at, cancel_reason |
| `dispense_line` | id, voucher_id, item_id, batch_id, qty. `batch_id` is the **optional batch the user asked for**. One line can be served from several batches: the batches actually picked at issue are the `stock_ledger` rows with `ref_type = 'dispense_line'` and `ref_id` = the line id |
| `supplier`, `purchase_order`, `purchase_order_line`, `goods_receipt`, `goods_receipt_line`, `supplier_return` | Purchasing. supplier (id, code unique, name, phone, active). goods_receipt (id, receipt_no unique, supplier_id, store_id, received_at, received_by (ref platform.user_account), supplier_ref, note). goods_receipt_line (id, receipt_id, item_id, batch_id, qty, unit_cost, created_at; batch number and expiry are on the batch row). Purchase orders and supplier returns: backlog |
| `stock_count`, `stock_count_line` | count (store_id, date, status). line (item_id, batch_id, system_qty, counted_qty, variance) |
| `controlled_drug_log` (immutable) | id, ledger_entry_id (unique), witness_id (ref platform.staff), patient_id (ref access.patient, null for movements without a patient), reason |
| `number_sequence` | id, name, scope (`''` when unused), next_value. Unique (name, scope). Used for voucher, goods receipt and purchase order numbers |
| `v_item_cost` (view) | item_id, last_cost (unit cost of the latest goods receipt line). Exposed to billing later |

**Precision:** quantities `numeric(14,3)`, money `numeric(14,4)`, unit conversion factors `numeric(14,6)`. **Append-only:** `stock_ledger` and `controlled_drug_log` (trigger blocks UPDATE, DELETE, TRUNCATE), like `audit_event`.

**Ledger reasons** are the `StockLedgerReason` values already in `docs/enums.md` (RECEIPT, USAGE, DISPENSE, TRANSFER_IN, TRANSFER_OUT, ADJUST, RETURN, WASTE, COUNT_VARIANCE, OPENING_BALANCE). No new values are added. Stock adjustments use `ADJUST`.

**Reversal when cancelling an issued voucher:** new `stock_ledger` rows with reason `DISPENSE`, a positive `qty_delta`, `ref_type = 'dispense_voucher_cancel'`, `ref_id` = the voucher **line** id (decision 11), and `reversal_of` = the original row. The different `ref_type` keeps the unique key from colliding, and no enum value is invented.

### Enum values to add to `docs/enums.md` (inventory section) in the same pull request

These are proposals. Check what `docs/enums.md` already defines for StoreType, StockLedgerReason and the trigger enums, and reuse those. Mention the additions in the PR description.

| Enum | Values | Phase |
|---|---|---|
| ItemCategory | DRUG, ANESTHETIC, SUPPLY, DISINFECTANT, IMPLANT, REAGENT | P1 |
| DispenseVoucherStatus | DRAFT, ISSUED, RECEIVED, CANCELLED (P1 does not use RECEIVED, it is added now to avoid a later migration) | P1 |
| Unit of measure | Not an enum. `base_uom` is text validated against a small list kept in the service (PCS, ML, MG, G, VIAL, AMPULE, TABLET, STRIP, BOX), so adding a unit needs no migration | P1 |
| RequisitionStatus | DRAFT, REQUESTED, APPROVED, ISSUED, RECEIVED, REJECTED, CANCELLED | Backlog |
| PurchaseOrderStatus | DRAFT, SENT, PARTIAL, RECEIVED, CANCELLED | Backlog |
| StockCountStatus | OPEN, REVIEW, POSTED, CANCELLED | Backlog |

### Reference register rows to confirm

Check that `dispense_voucher.patient_id`, `visit_id`, `controlled_drug_log.patient_id`, `witness_id`, `issued_by`, `received_by`, `entered_by` and `requested_by` are all named in `docs/reference-register.md`. Add any that are missing.

## 4. Endpoints

Paths are under `/api/v1/inventory`. **idem** means the `Idempotency-Key` header is required. Updates and actions carry the `version` the client read.

### Items and stores

| Method | Path | Permission | Notes | Phase |
|---|---|---|---|---|
| GET | `/items` | item.read | `q` (name, code, barcode), `category`, `familyId`, `controlled`, `active`, `storeId` with `inStockOnly`, paging, sort | **P1** |
| GET | `/items/{id}` | item.read | Includes family, barcodes, unit conversions | **P1** |
| GET | `/items/by-barcode/{barcode}` | item.read | Used by tablets | **P1** |
| POST | `/items` | item.write | Code unique. Triggers default by category. Controlled items must require batch | **P1** |
| PATCH | `/items/{id}` | item.write | version. Code and base unit cannot change once stock exists | **P1** |
| GET | `/stores` | stock.read | | **P1** |
| POST | `/stores` | store.write | Types: main, pharmacy, or, floor, nursery | **P1** |
| GET/POST/PATCH | `/item-families`, `/item-families/{id}` | item.read / write | | Backlog |
| GET | `/items/by-code/{code}` | item.read | | Backlog |
| POST | `/items/{id}/activate`, `/items/{id}/deactivate` | item.write | Deactivating an item with stock warns | Backlog |
| POST, DELETE | `/items/{id}/barcodes`, `/items/{id}/barcodes/{barcodeId}` | item.write | Barcode unique across items | Backlog |
| PUT | `/items/{id}/unit-conversions` | item.write | Replaces the list atomically | Backlog |
| GET, PATCH, POST | `/stores/{id}`, `/stores/{id}/activate`, `/stores/{id}/deactivate` | stock.read / store.write | | Backlog |

### Stock, batches, ledger

| Method | Path | Permission | Notes | Phase |
|---|---|---|---|---|
| POST | `/goods-receipts` | receive | **idem**. supplierId, storeId, lines (item, batchNo, expiryDate, qty, unitCost). Creates or updates batches, writes RECEIPT ledger rows in one transaction. Expiry required for items that require it | **P1** |
| GET | `/stock-balances` | stock.read | `storeId`, `itemId`, `category`, `lowOnly`, `nearExpiryDays` | **P1** |
| GET | `/items/{id}/stock` | stock.read | Per store and per batch | **P1** |
| GET | `/batches` | stock.read | `itemId`, `storeId`, `expiringWithinDays`, `includeExpired` | **P1** |
| GET | `/batch-suggestions` | stock.read | `itemId`, `storeId`, `qty`. First-expiring-first picks. Changes nothing | **P1** |
| GET | `/stock-ledger` | stock.read | `storeId`, `itemId`, `batchId`, `reason`, `from`, `to`, paging | **P1** |
| POST | `/stock-adjustments` | stock.adjust | **idem**. storeId, itemId, batchId, qtyDelta, reasonNote (mandatory), witnessStaffId for controlled items. Ledger reason `ADJUST`. A negative adjustment cannot make a balance negative | **P1** |
| GET | `/stock/low-stock`, `/stock/near-expiry`, `/stock/valuation` | stock.read | | Backlog |
| GET, PUT, DELETE | `/reorder-rules`, `/stores/{storeId}/reorder-rules/{itemId}`, `/reorder-rules/{id}` | stock.read / item.write | | Backlog |
| POST | `/stock-wastes`, `/opening-balances` | stock.adjust | **idem** | Backlog |

### Dispensing

| Method | Path | Permission | Notes | Phase |
|---|---|---|---|---|
| POST | `/dispense-vouchers` | dispense.create | patientId, visitId, storeId, lines. Status DRAFT. Voucher number from the local sequence | **P1** |
| GET | `/dispense-vouchers/{id}` | dispense.create | With lines | **P1** |
| POST | `/dispense-vouchers/{id}/issue` | dispense.issue | **idem**. version, witnessStaffId. Worked example in section 6 | **P1** |
| POST | `/dispense-vouchers/{id}/cancel` | dispense.issue | reason. If already issued, writes reversal ledger rows (reason DISPENSE, positive qty, ref_type `dispense_voucher_cancel`, reversal_of set; see section 3) | **P1** |
| GET, PATCH | `/dispense-vouchers`, `/dispense-vouchers/{id}` | dispense.create | PATCH only while DRAFT | Backlog |
| POST | `/dispense-vouchers/{id}/confirm-received`, `/dispense-vouchers/{id}/returns` | dispense.receive / issue | returns is **idem** | Backlog |

### Backlog areas

| Area | Endpoints |
|---|---|
| Kits | `GET /kits`, `GET /kits/{id}`, `GET /kits/{id}/expansion?storeId=`, `POST /kits`, `PATCH /kits/{id}`, activate and deactivate, `PUT /kits/{id}/lines` |
| Requisitions | list, get, create, patch (DRAFT only), then `submit`, `approve`, `reject`, `issue` (**idem**, TRANSFER_OUT), `receive` (**idem**, TRANSFER_IN), `cancel` |
| Purchasing | suppliers (CRUD, activate), purchase orders (create, patch while DRAFT, `send`, `cancel`), `GET /goods-receipts`, supplier returns (**idem**) |
| Stock counts | `GET /stock-counts`, `POST /stock-counts` (snapshot), `PUT /stock-counts/{id}/lines`, `submit`, `post` (**idem**, COUNT_VARIANCE rows), `cancel` |
| Controlled drugs, dashboard | `GET /controlled-drug-log`, `GET /dashboard` |
| Internal (integration phase) | `POST /internal/usage-deductions` (**idem** by `usageId`), `GET /internal/items`, `GET /internal/item-costs`, `GET /internal/dispense-lines`, `GET /internal/events` |

Service endpoints outside the versioned prefix: `GET /health` (no auth), `GET /docs` (Swagger), `GET /docs-json`.

## 5. Status flows

| Object | Flow |
|---|---|
| Dispense voucher | DRAFT, ISSUED, RECEIVED. CANCELLED from DRAFT or ISSUED |
| Requisition | DRAFT, REQUESTED, APPROVED, ISSUED, RECEIVED. REJECTED from REQUESTED. CANCELLED before ISSUED |
| Purchase order | DRAFT, SENT, PARTIAL, RECEIVED. CANCELLED from DRAFT or SENT |
| Stock count | OPEN, REVIEW, POSTED. CANCELLED from OPEN or REVIEW |

## 6. Worked example: `POST /dispense-vouchers/{id}/issue`

- **Purpose:** the pharmacist hands over a drafted voucher and stock leaves the store.
- **Body:** `{ "version": 2, "witnessStaffId": null }`. `witnessStaffId` is required when any line is controlled. Header `Idempotency-Key` required.
- **Preconditions:** status DRAFT, active store and items, matching version.
- **Steps.** The template's `IdempotencyService.execute()` opens the database transaction and handles the key. Inside it:
  1. Lock the voucher row (`SELECT ... FOR UPDATE` through `tx.$queryRaw`) so the same voucher cannot be issued twice.
  2. For each line, pick batches first-expiring first from the voucher's store, or use the batch on the line. Skip expired batches.
  3. **Lock the batch rows you picked** (`FOR UPDATE`, always in the same order, for example by batch id, to avoid deadlocks). Then sum the ledger for those batches. The lock is what stops two different vouchers from taking the last unit at the same time. Locking only the voucher does not.
  4. If a line cannot be fully covered, throw `businessRule('INSUFFICIENT_STOCK', ...)`. If only expired batches exist, throw `BATCH_EXPIRED`.
  5. Insert negative `stock_ledger` rows with reason DISPENSE, `ref_type = 'dispense_line'`, `ref_id` = the line id, one row per batch picked.
  6. Insert a `controlled_drug_log` row with the witness for each controlled line. No witness: `CONTROLLED_WITNESS_REQUIRED`.
  7. Set the voucher to ISSUED, record the issuer and time, increase `row_version`.
  8. `writeAudit(tx, ...)` and `writeOutbox(tx, ...)` with event `ItemDispensed`.
- **Response (200):** the voucher with status ISSUED and the batches picked per line.
- **Errors:** 401, 403, 404, 409 VERSION_STALE or IDEMPOTENCY_MISMATCH, 422 INVALID_STATE, INSUFFICIENT_STOCK, BATCH_EXPIRED, CONTROLLED_WITNESS_REQUIRED.
- **Jest tests (mock `PrismaService`):**
  1. A draft voucher with enough stock becomes ISSUED and the ledger rows reduce the balance by the quantity.
  2. The same key repeated returns the first result and writes nothing again.
  3. Only expired stock fails and nothing is written.
  4. A controlled item without a witness fails.
  5. A stale `version` returns 409.
- **Concurrency test (needs a real database, not a Jest mock):** two different vouchers for the last unit issued at the same time, so exactly one succeeds. Do it as a small script against your local database, because a mocked Prisma cannot show a real lock.

## 7. Events written by phase 1 endpoints

Names come from `docs/event-catalogue.md`. Each is written with `writeOutbox` in the same transaction. Nothing publishes yet.

| Endpoint | Event | Payload minimum |
|---|---|---|
| `POST /goods-receipts` | `StockReceived` | receiptId, lines [itemId, batchId, qty, unitCost] |
| `POST /dispense-vouchers/{id}/issue` | `ItemDispensed` | voucherId, patientId, visitId, lines [itemId, batchId, qty] |
| `POST /stock-adjustments` | None in phase 1. Check the catalogue for a fitting event | |

## 8. Seed plan (use the fake IDs from `docs/seed-identities.md`)

- Items: `item_paracetamol_500` (drug), `item_cannula_20g` (sized consumable), `item_suture_vicryl_2` (batch and expiry required), `item_fentanyl_controlled` (needs witness).
- Stores: `store_main`, `store_pharmacy`, `store_or`.
- Users and staff for `entered_by` and witnesses: `user_admin_001`, `staff_pharmacist_001`, `staff_nurse_001`.
- Patient and visit for vouchers: `patient_003`, `visit_001`.
- Families, suppliers and batches are local to inventory. Give them fixed IDs inside your seed so reruns are stable.
- Include at least one near-expiry batch, one expired batch, and one batch with exactly one unit, so the tests have real cases.
- Verify these names against the actual `docs/seed-identities.md` before use.

## 9. Open points

1. **Goods receipt into an existing batch with a different expiry.** Proposal: reject it. `docs/error-codes.md` says to add a code before using one, so add a reason such as `BATCH_EXPIRY_MISMATCH` (422 BUSINESS_RULE) in the same PR.
2. **Clinical usage when stock is zero.** The guide forbids negative stock, but a nurse cannot be blocked at the bedside. Phase 1 does not hit this. Decide it in the integration phase with the clinical owner (the same developer).
3. **`clinical.patient_item_usage` columns** `store_id`, `batch_id`, `witness_staff_id`: add only after the clinical owner confirms. Needed before integration.
4. **Kit lines that name a family** (for example "cannula"): the size is chosen at use, so `expansion` returns those lines as needing a choice.
5. **Average cost method** (moving average or first-in-first-out) for later. Phase 1 uses last received cost.

## 10. Decisions log

Decisions taken while building inventory-service. Newest decisions go at the bottom. A decision changes only by adding a new row that replaces an old one (say which). **OPEN** means not decided yet.

| # | Date | Decision | Reason | Services affected |
|---|---|---|---|---|
| 1 | 2026-12-06 | Ledger reasons reuse the `StockLedgerReason` values in `docs/enums.md`: stock adjustments use `ADJUST` (not ADJUSTMENT), seed and opening stock use `OPENING_BALANCE`. No new values are added. | `enums.md` comes from the architecture PDF, and the guide says never invent values for a column it defines. | inventory; analytics (reads ledger reasons) |
| 2 | 2026-12-06 | Cancelling an ISSUED voucher (D2) writes new `stock_ledger` rows with reason `DISPENSE`, a **positive** `qty_delta`, `ref_type = 'dispense_voucher_cancel'`, `ref_id` = the voucher id and `reversal_of` = the original row. `reversal_of` is unique, so a row is reversed only once. | The ledger is append-only. A different `ref_type` keeps the unique key `(ref_type, ref_id, reason, item_id, batch_id)` from colliding without a new enum value. | inventory; billing (charge reversal); analytics |
| 3 | 2026-12-06 | `stock_ledger.batch_id` is NOT NULL. Items that do not track batches (`requires_batch` and `requires_expiry` both false) use **one `DEFAULT` batch per item**: `batch_no = 'DEFAULT'`, no expiry, created on first receipt and reused. FEFO picks it last. | Postgres treats NULLs as distinct, so a NULL batch would let the ledger's unique key accept duplicates. One rule for every movement keeps balances and locks simple. | inventory; clinical (`patient_item_usage.batch_id` will always have a value) |
| 4 | 2026-12-06 | `controlled_drug_log` is append-only, like `stock_ledger` and `audit_event`: a trigger blocks UPDATE, DELETE and TRUNCATE (migration `ledger_immutable`). | It is a legal register of controlled drug movements. Corrections are new rows. | inventory |
| 5 | 2026-12-06 | Precision: quantities `Decimal(14,3)`, money and unit cost `Decimal(14,4)`, unit conversion factor `Decimal(14,6)`. APIs and events send all decimals as **strings** (qty with 3 decimals, money with 4). | The guide fixes decimal strings but not a precision. 3 decimals cover ml and partial units; 4 decimals keep unit costs exact before rounding to a price. | inventory; **billing must use the same precision** for item costs and quantities; clinical (usage quantities) |
| 6 | 2026-12-06 | `dispense_line.batch_id` is the **optional batch the user asked for**. The batches actually taken are the `stock_ledger` rows with `ref_type = 'dispense_line'` and `ref_id` = the line id. One line can be served from **several batches**. | Issue picks first-expiring-first, so one line can span batches, and a single column cannot hold them. The ledger is already the record of what moved. | inventory; billing (charges per line or per batch) |
| 7 | 2026-12-06 | Phase 1: issue **ignores `item.deduct_trigger`** and deducts every line. **Phase 2 rule:** once clinical usage deductions exist, issue must not deduct items with `deduct_trigger = USAGE`. USAGE items (for example cannula, suture) are floor stock that reaches the floors through requisitions and is deducted when used on a patient. | Phase 1 has no clinical usage feed, so ignoring the trigger cannot double-count yet. Counting twice is exactly what the triggers exist to prevent. | inventory; clinical; billing (`bill_trigger` follows the same rule) |
| 8 | 2026-12-02 (guide section 12), detailed 2026-12-06 | Cost = **last received cost**. Every ledger row stores its own `unit_cost`: RECEIPT rows the received cost, DISPENSE rows the picked batch's `unit_cost`. `v_item_cost` (later) reads goods receipt lines, so items that only have opening balance stock have **no cost yet**. **OPEN:** whether `v_item_cost` falls back to `batch.unit_cost`. | The guide's default while the costing method is open (spec open point 5). Storing cost per row keeps history right even if the method changes. | inventory; billing (pricing rules read item cost) |
| 9 | 2026-12-06 | `BATCH_EXPIRY_MISMATCH` (422 BUSINESS_RULE): a goods receipt cannot change the expiry of an existing batch. Receiving the same batch number with another expiry is rejected. Reason added to `docs/error-codes.md`. | Spec open point 1. One batch has one expiry; silently changing it would move FEFO order and expiry alerts for stock already on shelves. | inventory |
| 10 | 2026-12-02 (guide section 12) | Negative stock is **not allowed** in phase 1: issuing fails with `INSUFFICIENT_STOCK`. **OPEN:** clinical usage at the bedside when stock is zero (a nurse cannot be blocked). Decide in the integration phase with the clinical owner. | Guide default. Spec open point 2. | inventory; clinical |
| 11 | 2026-12-06 | **Replaces the `ref_id` part of #2.** Reversal rows written when an ISSUED voucher is cancelled have `ref_id` = the **voucher line id** (not the voucher id); `ref_type` stays `'dispense_voucher_cancel'`, reason `DISPENSE`, positive qty, `reversal_of` set. | With the voucher id, two lines of the same voucher that took the same item from the same batch would produce two reversal rows with the same `(ref_type, ref_id, reason, item_id, batch_id)` and break the unique key. The original DISPENSE rows are already unique per line and batch, so their reversals are too. | inventory; billing (match a reversal to its line) |
| 12 | 2026-12-06 | Cancelling an ISSUED voucher that has a controlled line needs `witnessStaffId` (422 `CONTROLLED_WITNESS_REQUIRED`) and writes a `controlled_drug_log` row for each reversal. Cancelling writes an audit row but **no outbox event** until `DispenseVoucherCancelled` is confirmed (see "For billing-service"). | Every controlled drug movement, in or out, is witnessed and logged (same rule as issue, receipt and adjustment). | inventory; billing |
| 13 | 2026-12-06 | Item rules on create and update: a controlled item must require a batch; an item that requires an expiry must require a batch (400 otherwise; `requires_batch` defaults to true in both cases). Default triggers by category: DRUG and ANESTHETIC deduct and bill on `DISPENSE`; SUPPLY, DISINFECTANT, IMPLANT and REAGENT on `USAGE`. `base_uom` must be one of PCS, ML, MG, G, VIAL, AMPULE, TABLET, STRIP, BOX. Code and base unit cannot change once the item has any ledger row (422 `ITEM_HAS_STOCK_MOVEMENTS`). | Spec section 4. Expiry lives on the batch (#3), so expiry without batch tracking would land in the DEFAULT batch, which has no expiry. Ledger quantities are in the base unit, so it cannot change under them. | inventory; billing (`bill_trigger` defaults); clinical (`deduct_trigger` defaults) |
| 14 | 2026-12-06 | Stock adjustments (`POST /stock-adjustments`) write reason `ADJUST`, `ref_type = 'stock_adjustment'`, `ref_id` = a new id per adjustment (there is no adjustment table), `note` = the mandatory reason note, `unit_cost` = the batch cost. A negative adjustment locks the batch and cannot make it negative. **No outbox event**: `StockDeducted` in the catalogue reads like a usage deduction, and billing must not charge an adjustment. | Spec section 7 ("None in phase 1"). | inventory; analytics (later) |

### For billing-service

What billing-service depends on from inventory. Ask the inventory owner (@be5o) before relying on anything that is not listed here.

**Decisions:**
- **5 (precision):** quantities `numeric(14,3)`, money `numeric(14,4)`, both sent as decimal strings. Billing's item cost and charge quantity columns should use the same precision so values round-trip exactly.
- **6 (picks per line):** one dispense line can be taken from several batches. `ItemDispensed` therefore has **one entry per batch taken**, not one per voucher line. Group by `lineId` to get the line total.
- **8 (cost):** item cost is the last received cost. Inventory will expose it through `v_item_cost` / `GET /internal/item-costs` (backlog). Items with only opening balance stock have no cost there yet (OPEN).

**Events** (written to `outbox_event` in the same transaction; nothing publishes them in this phase). All ids are UUIDs, quantities and money are decimal strings, and times are ISO 8601 UTC.

| Event | Written by | Aggregate | Payload |
|---|---|---|---|
| `StockReceived` | `POST /goods-receipts` | `goods_receipt` / receipt id | `receiptId`, `receiptNo`, `storeId`, `supplierId`, `lines: [{ itemId, batchId, qty, unitCost }]`, `occurredAt` (the receipt's `receivedAt`) |
| `ItemDispensed` | `POST /dispense-vouchers/{id}/issue` | `dispense_voucher` / voucher id | `voucherId`, `voucherNo`, `patientId`, `visitId` (may be null), `storeId`, `lines: [{ lineId, itemId, batchId, qty }]` (one entry per batch taken; qty positive), `occurredAt` |

`ItemDispensed` carries no price or cost. Billing prices it from its own price list and from item cost (decision 8).

**OPEN: the event for cancelling an ISSUED voucher.** `docs/event-catalogue.md` has no event for this, so billing cannot reverse the charges it posted from `ItemDispensed`. **Proposal, to confirm with Basel (billing) and Khaled (event catalogue owner):**

| Event | Producer | Consumers | Payload |
|---|---|---|---|
| `DispenseVoucherCancelled` | inventory, `POST /dispense-vouchers/{id}/cancel` when the voucher was ISSUED (a DRAFT cancel moves no stock and writes no event) | billing (reverse the charges), analytics | `voucherId`, `voucherNo`, `patientId`, `visitId`, `storeId`, `reason`, `lines: [{ lineId, itemId, batchId, qty, reversalOfLedgerEntryId }]` (qty positive = returned to stock, one entry per reversed ledger row; the reversal rows themselves have `ref_id` = the line id, decision 11), `occurredAt` |

`POST /dispense-vouchers/{id}/cancel` is built (2026-12-06) and writes the ledger reversal rows and an audit row, but **no event** until this is confirmed. Once confirmed, the event goes into `docs/event-catalogue.md` and the endpoint writes it in the same transaction.
