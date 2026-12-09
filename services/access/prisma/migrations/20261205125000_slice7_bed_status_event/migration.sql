-- Hand-written to match what Prisma generates for BedStatusEvent.

-- CreateTable
CREATE TABLE "bed_status_event" (
    "id" UUID NOT NULL,
    "bed_id" UUID NOT NULL,
    "status" "bed_status" NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by_user_id" UUID,

    CONSTRAINT "bed_status_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bed_status_event_bed_id_at_idx" ON "bed_status_event"("bed_id", "at");

-- AddForeignKey
ALTER TABLE "bed_status_event" ADD CONSTRAINT "bed_status_event_bed_id_fkey" FOREIGN KEY ("bed_id") REFERENCES "bed"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
