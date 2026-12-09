-- Hand-written to match what Prisma generates for PatientIdentifier and RelatedPerson.

-- CreateEnum
CREATE TYPE "patient_identifier_system" AS ENUM ('BLUESOFT_CARD', 'PAPER_FILE', 'PASSPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "related_person_relation" AS ENUM ('SPOUSE', 'GUARANTOR', 'GUARDIAN', 'RELATIVE');

-- CreateTable
CREATE TABLE "patient_identifier" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "system" "patient_identifier_system" NOT NULL,
    "value" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "patient_identifier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "related_person" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "relation" "related_person_relation" NOT NULL,
    "full_name" TEXT NOT NULL,
    "national_id" TEXT,
    "phone" TEXT,
    "is_guarantor" BOOLEAN NOT NULL DEFAULT false,
    "is_consent_signatory" BOOLEAN NOT NULL DEFAULT false,
    "linked_patient_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "related_person_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "patient_identifier_patient_id_idx" ON "patient_identifier"("patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "patient_identifier_system_value_key" ON "patient_identifier"("system", "value");

-- CreateIndex
CREATE INDEX "related_person_patient_id_idx" ON "related_person"("patient_id");

-- CreateIndex
CREATE INDEX "related_person_linked_patient_id_idx" ON "related_person"("linked_patient_id");

-- AddForeignKey
ALTER TABLE "patient_identifier" ADD CONSTRAINT "patient_identifier_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "related_person" ADD CONSTRAINT "related_person_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "related_person" ADD CONSTRAINT "related_person_linked_patient_id_fkey" FOREIGN KEY ("linked_patient_id") REFERENCES "patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;
