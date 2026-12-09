-- Hand-written to match what Prisma generates for Stay, StayCompanion and BedAssignment.

-- CreateEnum
CREATE TYPE "stay_status" AS ENUM ('PLANNED', 'ADMITTED', 'CLINICALLY_DISCHARGED', 'FIN_CLEARED', 'DEPARTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "stay" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "admission_reason" TEXT,
    "package_id" UUID,
    "admitted_at" TIMESTAMPTZ(6),
    "expected_discharge_at" TIMESTAMPTZ(6),
    "clinical_discharge_at" TIMESTAMPTZ(6),
    "financial_clear_at" TIMESTAMPTZ(6),
    "departed_at" TIMESTAMPTZ(6),
    "discharge_condition" TEXT,
    "status" "stay_status" NOT NULL DEFAULT 'PLANNED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "stay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_companion" (
    "id" UUID NOT NULL,
    "stay_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "national_id" TEXT,
    "relation" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "stay_companion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bed_assignment" (
    "id" UUID NOT NULL,
    "stay_id" UUID NOT NULL,
    "bed_id" UUID NOT NULL,
    "from_ts" TIMESTAMPTZ(6) NOT NULL,
    "to_ts" TIMESTAMPTZ(6),
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bed_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stay_visit_id_idx" ON "stay"("visit_id");

-- CreateIndex
CREATE INDEX "stay_status_idx" ON "stay"("status");

-- CreateIndex
CREATE INDEX "stay_companion_stay_id_idx" ON "stay_companion"("stay_id");

-- CreateIndex
CREATE INDEX "bed_assignment_stay_id_idx" ON "bed_assignment"("stay_id");

-- CreateIndex
CREATE INDEX "bed_assignment_bed_id_to_ts_idx" ON "bed_assignment"("bed_id", "to_ts");

-- AddForeignKey
ALTER TABLE "stay" ADD CONSTRAINT "stay_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_companion" ADD CONSTRAINT "stay_companion_stay_id_fkey" FOREIGN KEY ("stay_id") REFERENCES "stay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bed_assignment" ADD CONSTRAINT "bed_assignment_stay_id_fkey" FOREIGN KEY ("stay_id") REFERENCES "stay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bed_assignment" ADD CONSTRAINT "bed_assignment_bed_id_fkey" FOREIGN KEY ("bed_id") REFERENCES "bed"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
