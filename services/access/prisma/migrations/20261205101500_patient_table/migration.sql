-- Hand-written to match what Prisma generates for the Patient model, plus one custom object:
-- the sequence that gives every new patient a hospital file number (MRN).

-- CreateEnum
CREATE TYPE "patient_status" AS ENUM ('ACTIVE', 'MERGED', 'DECEASED');

-- CreateEnum
CREATE TYPE "sex" AS ENUM ('MALE', 'FEMALE');

-- CreateEnum
CREATE TYPE "marital_status" AS ENUM ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED');

-- CreateEnum
CREATE TYPE "blood_group" AS ENUM ('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG');

-- Custom: the counter behind the MRN. nextval() hands out 1, 2, 3 ... and is safe when two
-- requests register patients at the same moment. Numbers may have gaps (a rolled-back insert
-- still uses one). That is normal and fine: an MRN must be unique, not gapless.
CREATE SEQUENCE "patient_mrn_seq" START 1;

-- CreateTable
CREATE TABLE "patient" (
    "id" UUID NOT NULL,
    "mrn" TEXT NOT NULL DEFAULT ('MRN-'::text || lpad((nextval('patient_mrn_seq'::regclass))::text, 6, '0'::text)),
    "full_name_ar" TEXT NOT NULL,
    "full_name_en" TEXT,
    "national_id" TEXT,
    "birth_date" DATE,
    "sex" "sex" NOT NULL,
    "nationality" TEXT,
    "religion" TEXT,
    "marital_status" "marital_status",
    "blood_group" "blood_group",
    "phone" TEXT,
    "whatsapp" TEXT,
    "email" TEXT,
    "address" TEXT,
    "governorate" TEXT,
    "occupation" TEXT,
    "referral_source" TEXT,
    "status" "patient_status" NOT NULL DEFAULT 'ACTIVE',
    "merged_into_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "patient_pkey" PRIMARY KEY ("id")
);

-- Custom: the sequence belongs to the column, so dropping the table drops the sequence too.
ALTER SEQUENCE "patient_mrn_seq" OWNED BY "patient"."mrn";

-- CreateIndex
CREATE UNIQUE INDEX "patient_mrn_key" ON "patient"("mrn");

-- CreateIndex
CREATE UNIQUE INDEX "patient_national_id_key" ON "patient"("national_id");

-- CreateIndex
CREATE INDEX "patient_full_name_ar_idx" ON "patient"("full_name_ar");

-- CreateIndex
CREATE INDEX "patient_phone_idx" ON "patient"("phone");

-- CreateIndex
CREATE INDEX "patient_status_idx" ON "patient"("status");

-- CreateIndex
CREATE INDEX "patient_merged_into_id_idx" ON "patient"("merged_into_id");

-- AddForeignKey
ALTER TABLE "patient" ADD CONSTRAINT "patient_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;
