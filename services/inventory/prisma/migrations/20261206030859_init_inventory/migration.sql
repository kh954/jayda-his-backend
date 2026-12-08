-- CreateEnum
CREATE TYPE "store_type" AS ENUM ('MAIN', 'PHARMACY', 'OR', 'FLOOR', 'NURSERY');

-- CreateEnum
CREATE TYPE "stock_ledger_reason" AS ENUM ('RECEIPT', 'USAGE', 'DISPENSE', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUST', 'RETURN', 'WASTE', 'COUNT_VARIANCE', 'OPENING_BALANCE');

-- CreateEnum
CREATE TYPE "deduct_trigger" AS ENUM ('USAGE', 'DISPENSE');

-- CreateEnum
CREATE TYPE "bill_trigger" AS ENUM ('USAGE', 'DISPENSE');

-- CreateEnum
CREATE TYPE "item_category" AS ENUM ('DRUG', 'ANESTHETIC', 'SUPPLY', 'DISINFECTANT', 'IMPLANT', 'REAGENT');

-- CreateEnum
CREATE TYPE "dispense_voucher_status" AS ENUM ('DRAFT', 'ISSUED', 'RECEIVED', 'CANCELLED');

-- CreateTable
CREATE TABLE "item_family" (
    "id" UUID NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "item_family_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "legacy_code" TEXT,
    "family_id" UUID,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "generic_name" TEXT,
    "category" "item_category" NOT NULL,
    "strength" TEXT,
    "size_spec" TEXT,
    "base_uom" TEXT NOT NULL,
    "controlled" BOOLEAN NOT NULL DEFAULT false,
    "requires_batch" BOOLEAN NOT NULL DEFAULT false,
    "requires_expiry" BOOLEAN NOT NULL DEFAULT false,
    "deduct_trigger" "deduct_trigger" NOT NULL,
    "bill_trigger" "bill_trigger" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_barcode" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "barcode" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "item_barcode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_conversion" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "from_uom" TEXT NOT NULL,
    "to_uom" TEXT NOT NULL,
    "factor" DECIMAL(14,6) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "unit_conversion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "store_type" "store_type" NOT NULL,
    "parent_store_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "store_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "batch_no" TEXT NOT NULL,
    "expiry_date" DATE,
    "supplier_id" UUID,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt" (
    "id" UUID NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "received_by" UUID NOT NULL,
    "supplier_ref" TEXT,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "goods_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt_line" (
    "id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goods_receipt_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_ledger" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "qty_delta" DECIMAL(14,3) NOT NULL,
    "reason" "stock_ledger_reason" NOT NULL,
    "ref_type" TEXT NOT NULL,
    "ref_id" UUID NOT NULL,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "event_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entered_by" UUID NOT NULL,
    "note" TEXT,
    "reversal_of" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispense_voucher" (
    "id" UUID NOT NULL,
    "voucher_no" TEXT NOT NULL,
    "patient_id" UUID NOT NULL,
    "patient_name" TEXT,
    "patient_mrn" TEXT,
    "visit_id" UUID,
    "store_id" UUID NOT NULL,
    "status" "dispense_voucher_status" NOT NULL DEFAULT 'DRAFT',
    "issued_by" UUID,
    "issued_at" TIMESTAMPTZ(6),
    "received_by" UUID,
    "received_at" TIMESTAMPTZ(6),
    "cancelled_by" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "dispense_voucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispense_line" (
    "id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "batch_id" UUID,
    "qty" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "dispense_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "controlled_drug_log" (
    "id" UUID NOT NULL,
    "ledger_entry_id" UUID NOT NULL,
    "witness_id" UUID NOT NULL,
    "patient_id" UUID,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "controlled_drug_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "number_sequence" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT '',
    "next_value" BIGINT NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "number_sequence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "item_code_key" ON "item"("code");

-- CreateIndex
CREATE INDEX "item_family_id_idx" ON "item"("family_id");

-- CreateIndex
CREATE INDEX "item_category_idx" ON "item"("category");

-- CreateIndex
CREATE INDEX "item_legacy_code_idx" ON "item"("legacy_code");

-- CreateIndex
CREATE UNIQUE INDEX "item_barcode_barcode_key" ON "item_barcode"("barcode");

-- CreateIndex
CREATE INDEX "item_barcode_item_id_idx" ON "item_barcode"("item_id");

-- CreateIndex
CREATE INDEX "unit_conversion_item_id_idx" ON "unit_conversion"("item_id");

-- CreateIndex
CREATE INDEX "store_parent_store_id_idx" ON "store"("parent_store_id");

-- CreateIndex
CREATE INDEX "store_store_type_idx" ON "store"("store_type");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_code_key" ON "supplier"("code");

-- CreateIndex
CREATE INDEX "batch_supplier_id_idx" ON "batch"("supplier_id");

-- CreateIndex
CREATE INDEX "batch_expiry_date_idx" ON "batch"("expiry_date");

-- CreateIndex
CREATE UNIQUE INDEX "batch_item_id_batch_no_key" ON "batch"("item_id", "batch_no");

-- CreateIndex
CREATE UNIQUE INDEX "goods_receipt_receipt_no_key" ON "goods_receipt"("receipt_no");

-- CreateIndex
CREATE INDEX "goods_receipt_supplier_id_idx" ON "goods_receipt"("supplier_id");

-- CreateIndex
CREATE INDEX "goods_receipt_store_id_idx" ON "goods_receipt"("store_id");

-- CreateIndex
CREATE INDEX "goods_receipt_received_at_idx" ON "goods_receipt"("received_at");

-- CreateIndex
CREATE INDEX "goods_receipt_line_receipt_id_idx" ON "goods_receipt_line"("receipt_id");

-- CreateIndex
CREATE INDEX "goods_receipt_line_item_id_created_at_idx" ON "goods_receipt_line"("item_id", "created_at");

-- CreateIndex
CREATE INDEX "goods_receipt_line_batch_id_idx" ON "goods_receipt_line"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_ledger_reversal_of_key" ON "stock_ledger"("reversal_of");

-- CreateIndex
CREATE INDEX "stock_ledger_store_id_item_id_batch_id_idx" ON "stock_ledger"("store_id", "item_id", "batch_id");

-- CreateIndex
CREATE INDEX "stock_ledger_item_id_idx" ON "stock_ledger"("item_id");

-- CreateIndex
CREATE INDEX "stock_ledger_batch_id_idx" ON "stock_ledger"("batch_id");

-- CreateIndex
CREATE INDEX "stock_ledger_reason_idx" ON "stock_ledger"("reason");

-- CreateIndex
CREATE INDEX "stock_ledger_event_at_idx" ON "stock_ledger"("event_at");

-- CreateIndex
CREATE UNIQUE INDEX "stock_ledger_ref_type_ref_id_reason_item_id_batch_id_key" ON "stock_ledger"("ref_type", "ref_id", "reason", "item_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "dispense_voucher_voucher_no_key" ON "dispense_voucher"("voucher_no");

-- CreateIndex
CREATE INDEX "dispense_voucher_patient_id_idx" ON "dispense_voucher"("patient_id");

-- CreateIndex
CREATE INDEX "dispense_voucher_visit_id_idx" ON "dispense_voucher"("visit_id");

-- CreateIndex
CREATE INDEX "dispense_voucher_store_id_idx" ON "dispense_voucher"("store_id");

-- CreateIndex
CREATE INDEX "dispense_voucher_status_idx" ON "dispense_voucher"("status");

-- CreateIndex
CREATE INDEX "dispense_line_voucher_id_idx" ON "dispense_line"("voucher_id");

-- CreateIndex
CREATE INDEX "dispense_line_item_id_idx" ON "dispense_line"("item_id");

-- CreateIndex
CREATE INDEX "dispense_line_batch_id_idx" ON "dispense_line"("batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "controlled_drug_log_ledger_entry_id_key" ON "controlled_drug_log"("ledger_entry_id");

-- CreateIndex
CREATE INDEX "controlled_drug_log_witness_id_idx" ON "controlled_drug_log"("witness_id");

-- CreateIndex
CREATE INDEX "controlled_drug_log_patient_id_idx" ON "controlled_drug_log"("patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "number_sequence_name_scope_key" ON "number_sequence"("name", "scope");

-- AddForeignKey
ALTER TABLE "item" ADD CONSTRAINT "item_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "item_family"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_barcode" ADD CONSTRAINT "item_barcode_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_conversion" ADD CONSTRAINT "unit_conversion_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store" ADD CONSTRAINT "store_parent_store_id_fkey" FOREIGN KEY ("parent_store_id") REFERENCES "store"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt" ADD CONSTRAINT "goods_receipt_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt" ADD CONSTRAINT "goods_receipt_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "goods_receipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_reversal_of_fkey" FOREIGN KEY ("reversal_of") REFERENCES "stock_ledger"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispense_voucher" ADD CONSTRAINT "dispense_voucher_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispense_line" ADD CONSTRAINT "dispense_line_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "dispense_voucher"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispense_line" ADD CONSTRAINT "dispense_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispense_line" ADD CONSTRAINT "dispense_line_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "controlled_drug_log" ADD CONSTRAINT "controlled_drug_log_ledger_entry_id_fkey" FOREIGN KEY ("ledger_entry_id") REFERENCES "stock_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
