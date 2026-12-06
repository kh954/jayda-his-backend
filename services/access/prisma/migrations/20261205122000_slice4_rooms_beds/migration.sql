-- Hand-written to match what Prisma generates for RoomType, Room and Bed.

-- CreateEnum
CREATE TYPE "room_unit" AS ENUM ('WARD', 'SUITE', 'NURSERY');

-- CreateEnum
CREATE TYPE "bed_status" AS ENUM ('VACANT', 'OCCUPIED', 'AWAITING_EXIT', 'CLEANING', 'BLOCKED');

-- CreateTable
CREATE TABLE "room_type" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "level" TEXT,
    "price_tier_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "room_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "floor" INTEGER,
    "room_type_id" UUID NOT NULL,
    "unit" "room_unit" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bed" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "current_status" "bed_status" NOT NULL DEFAULT 'VACANT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "bed_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "room_code_key" ON "room"("code");

-- CreateIndex
CREATE INDEX "room_room_type_id_idx" ON "room"("room_type_id");

-- CreateIndex
CREATE INDEX "room_unit_idx" ON "room"("unit");

-- CreateIndex
CREATE INDEX "bed_current_status_idx" ON "bed"("current_status");

-- CreateIndex
CREATE UNIQUE INDEX "bed_room_id_code_key" ON "bed"("room_id", "code");

-- AddForeignKey
ALTER TABLE "room" ADD CONSTRAINT "room_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bed" ADD CONSTRAINT "bed_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
