-- Hand-written to match what Prisma generates for Visit.

-- CreateEnum
CREATE TYPE "visit_type" AS ENUM ('OUTPATIENT', 'INPATIENT', 'DAY_CASE', 'EMERGENCY');

-- CreateEnum
CREATE TYPE "visit_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "payer_type" AS ENUM ('CASH', 'COMPANY', 'SYNDICATE', 'INSURER');

-- CreateTable
CREATE TABLE "visit" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "visit_type" "visit_type" NOT NULL,
    "specialty_id" UUID,
    "attending_staff_id" UUID,
    "referring_doctor" TEXT,
    "payer_type" "payer_type" NOT NULL DEFAULT 'CASH',
    "payer_contract_id" UUID,
    "price_tier_id" UUID,
    "appointment_id" UUID,
    "ivf_cycle_id" UUID,
    "pregnancy_episode_id" UUID,
    "legacy_visit_code" TEXT,
    "status" "visit_status" NOT NULL DEFAULT 'OPEN',
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "visit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "visit_appointment_id_key" ON "visit"("appointment_id");

-- CreateIndex
CREATE INDEX "visit_patient_id_idx" ON "visit"("patient_id");

-- CreateIndex
CREATE INDEX "visit_status_idx" ON "visit"("status");

-- CreateIndex
CREATE INDEX "visit_visit_type_idx" ON "visit"("visit_type");

-- CreateIndex
CREATE INDEX "visit_opened_at_idx" ON "visit"("opened_at");

-- AddForeignKey
ALTER TABLE "visit" ADD CONSTRAINT "visit_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
