-- Hand-written to match what Prisma generates for PatientMergeLog.

-- CreateTable
CREATE TABLE "patient_merge_log" (
    "id" UUID NOT NULL,
    "kept_id" UUID NOT NULL,
    "merged_id" UUID NOT NULL,
    "merged_by" UUID,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "patient_merge_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "patient_merge_log_kept_id_idx" ON "patient_merge_log"("kept_id");

-- CreateIndex
CREATE INDEX "patient_merge_log_merged_id_idx" ON "patient_merge_log"("merged_id");

-- AddForeignKey
ALTER TABLE "patient_merge_log" ADD CONSTRAINT "patient_merge_log_kept_id_fkey" FOREIGN KEY ("kept_id") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_merge_log" ADD CONSTRAINT "patient_merge_log_merged_id_fkey" FOREIGN KEY ("merged_id") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
