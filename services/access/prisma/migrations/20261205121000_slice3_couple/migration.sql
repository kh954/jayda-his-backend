-- Hand-written to match what Prisma generates for Couple.

-- CreateEnum
CREATE TYPE "couple_status" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateTable
CREATE TABLE "couple" (
    "id" UUID NOT NULL,
    "female_patient_id" UUID NOT NULL,
    "male_patient_id" UUID NOT NULL,
    "marriage_date" DATE,
    "infertility_years" INTEGER,
    "status" "couple_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "couple_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "couple_female_patient_id_idx" ON "couple"("female_patient_id");

-- CreateIndex
CREATE INDEX "couple_male_patient_id_idx" ON "couple"("male_patient_id");

-- CreateIndex
CREATE INDEX "couple_status_idx" ON "couple"("status");

-- AddForeignKey
ALTER TABLE "couple" ADD CONSTRAINT "couple_female_patient_id_fkey" FOREIGN KEY ("female_patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "couple" ADD CONSTRAINT "couple_male_patient_id_fkey" FOREIGN KEY ("male_patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
