-- CreateEnum
CREATE TYPE "schedule_exception_kind" AS ENUM ('LEAVE', 'HOLIDAY', 'EXTRA_SESSION', 'CLOSURE');

-- CreateEnum
CREATE TYPE "slot_status" AS ENUM ('OPEN', 'HELD', 'BOOKED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "appointment_status" AS ENUM ('BOOKED', 'ARRIVED', 'IN_CONSULTATION', 'COMPLETED', 'NO_SHOW', 'CANCELLED');

-- CreateEnum
CREATE TYPE "appointment_source" AS ENUM ('RECEPTION', 'PHONE', 'WALK_IN');

-- CreateEnum
CREATE TYPE "appointment_event_type" AS ENUM ('BOOKED', 'RESCHEDULED', 'CANCELLED', 'CHECKED_IN', 'STARTED', 'COMPLETED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "queue_state" AS ENUM ('WAITING', 'CALLED', 'IN_CONSULTATION', 'DONE', 'LEFT');

-- CreateEnum
CREATE TYPE "queue_priority" AS ENUM ('NORMAL', 'PRIORITY', 'URGENT');

-- CreateEnum
CREATE TYPE "waitlist_status" AS ENUM ('WAITING', 'BOOKED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "reminder_channel" AS ENUM ('SMS', 'WHATSAPP');

-- CreateTable
CREATE TABLE "specialty" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "specialty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic" (
    "id" UUID NOT NULL,
    "specialty_id" UUID NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT,
    "location" TEXT,
    "default_slot_minutes" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "clinic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_profile" (
    "id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "display_name_ar" TEXT NOT NULL,
    "display_name_en" TEXT,
    "title" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deactivated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "doctor_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_clinic" (
    "id" UUID NOT NULL,
    "doctor_profile_id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "consultation_minutes" INTEGER NOT NULL,
    "fee_service_id" UUID,
    "followup_fee_service_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "doctor_clinic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_type" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT,
    "duration_minutes" INTEGER NOT NULL,
    "fee_service_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "appointment_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_template" (
    "id" UUID NOT NULL,
    "doctor_clinic_id" UUID NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "start_time" TIME(0) NOT NULL,
    "end_time" TIME(0) NOT NULL,
    "slot_minutes" INTEGER NOT NULL,
    "max_overbook" INTEGER NOT NULL DEFAULT 0,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "schedule_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_exception" (
    "id" UUID NOT NULL,
    "doctor_profile_id" UUID,
    "date_from" DATE NOT NULL,
    "date_to" DATE NOT NULL,
    "kind" "schedule_exception_kind" NOT NULL,
    "reason" TEXT NOT NULL,
    "doctor_clinic_id" UUID,
    "start_time" TIME(0),
    "end_time" TIME(0),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "schedule_exception_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "slot" (
    "id" UUID NOT NULL,
    "doctor_clinic_id" UUID NOT NULL,
    "schedule_template_id" UUID,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "status" "slot_status" NOT NULL DEFAULT 'OPEN',
    "held_by" UUID,
    "held_until" TIMESTAMPTZ(6),
    "block_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "slot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "patient_name" TEXT NOT NULL,
    "patient_phone" TEXT,
    "clinic_id" UUID NOT NULL,
    "doctor_profile_id" UUID NOT NULL,
    "type_id" UUID NOT NULL,
    "slot_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "appointment_status" NOT NULL DEFAULT 'BOOKED',
    "overbooked" BOOLEAN NOT NULL DEFAULT false,
    "booked_by" UUID NOT NULL,
    "booked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" "appointment_source" NOT NULL,
    "cancel_reason" TEXT,
    "rescheduled_from" UUID,
    "ivf_cycle_id" UUID,
    "ivf_stage_id" UUID,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_event" (
    "id" UUID NOT NULL,
    "appointment_id" UUID NOT NULL,
    "event" "appointment_event_type" NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" UUID NOT NULL,
    "details" JSONB,

    CONSTRAINT "appointment_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "queue_entry" (
    "id" UUID NOT NULL,
    "appointment_id" UUID,
    "patient_id" UUID NOT NULL,
    "patient_name" TEXT NOT NULL,
    "clinic_id" UUID NOT NULL,
    "doctor_profile_id" UUID NOT NULL,
    "queue_date" DATE NOT NULL,
    "queue_no" INTEGER NOT NULL,
    "priority" "queue_priority" NOT NULL DEFAULT 'NORMAL',
    "state" "queue_state" NOT NULL DEFAULT 'WAITING',
    "checked_in_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "called_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "left_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "queue_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waitlist_entry" (
    "id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "patient_name" TEXT NOT NULL,
    "patient_phone" TEXT,
    "clinic_id" UUID NOT NULL,
    "doctor_profile_id" UUID,
    "desired_from" DATE NOT NULL,
    "desired_to" DATE NOT NULL,
    "status" "waitlist_status" NOT NULL DEFAULT 'WAITING',
    "notes" TEXT,
    "appointment_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "waitlist_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder_rule" (
    "id" UUID NOT NULL,
    "clinic_id" UUID NOT NULL,
    "hours_before" INTEGER NOT NULL,
    "channel" "reminder_channel" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "row_version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "reminder_rule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "specialty_code_key" ON "specialty"("code");

-- CreateIndex
CREATE INDEX "clinic_specialty_id_idx" ON "clinic"("specialty_id");

-- CreateIndex
CREATE INDEX "clinic_active_idx" ON "clinic"("active");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_profile_staff_id_key" ON "doctor_profile"("staff_id");

-- CreateIndex
CREATE INDEX "doctor_profile_active_idx" ON "doctor_profile"("active");

-- CreateIndex
CREATE INDEX "doctor_clinic_clinic_id_idx" ON "doctor_clinic"("clinic_id");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_clinic_doctor_profile_id_clinic_id_key" ON "doctor_clinic"("doctor_profile_id", "clinic_id");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_type_code_key" ON "appointment_type"("code");

-- CreateIndex
CREATE INDEX "schedule_template_doctor_clinic_id_weekday_idx" ON "schedule_template"("doctor_clinic_id", "weekday");

-- CreateIndex
CREATE INDEX "schedule_exception_doctor_profile_id_date_from_date_to_idx" ON "schedule_exception"("doctor_profile_id", "date_from", "date_to");

-- CreateIndex
CREATE INDEX "schedule_exception_date_from_date_to_idx" ON "schedule_exception"("date_from", "date_to");

-- CreateIndex
CREATE INDEX "slot_starts_at_status_idx" ON "slot"("starts_at", "status");

-- CreateIndex
CREATE UNIQUE INDEX "slot_doctor_clinic_id_starts_at_key" ON "slot"("doctor_clinic_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointment_patient_id_starts_at_idx" ON "appointment"("patient_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointment_doctor_profile_id_starts_at_idx" ON "appointment"("doctor_profile_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointment_clinic_id_starts_at_idx" ON "appointment"("clinic_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointment_slot_id_status_idx" ON "appointment"("slot_id", "status");

-- CreateIndex
CREATE INDEX "appointment_status_starts_at_idx" ON "appointment"("status", "starts_at");

-- CreateIndex
CREATE INDEX "appointment_event_appointment_id_at_idx" ON "appointment_event"("appointment_id", "at");

-- CreateIndex
CREATE INDEX "queue_entry_clinic_id_queue_date_state_idx" ON "queue_entry"("clinic_id", "queue_date", "state");

-- CreateIndex
CREATE INDEX "queue_entry_appointment_id_idx" ON "queue_entry"("appointment_id");

-- CreateIndex
CREATE UNIQUE INDEX "queue_entry_doctor_profile_id_queue_date_queue_no_key" ON "queue_entry"("doctor_profile_id", "queue_date", "queue_no");

-- CreateIndex
CREATE INDEX "waitlist_entry_clinic_id_status_desired_from_idx" ON "waitlist_entry"("clinic_id", "status", "desired_from");

-- CreateIndex
CREATE INDEX "waitlist_entry_patient_id_status_idx" ON "waitlist_entry"("patient_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "reminder_rule_clinic_id_hours_before_channel_key" ON "reminder_rule"("clinic_id", "hours_before", "channel");

-- AddForeignKey
ALTER TABLE "clinic" ADD CONSTRAINT "clinic_specialty_id_fkey" FOREIGN KEY ("specialty_id") REFERENCES "specialty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_clinic" ADD CONSTRAINT "doctor_clinic_doctor_profile_id_fkey" FOREIGN KEY ("doctor_profile_id") REFERENCES "doctor_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_clinic" ADD CONSTRAINT "doctor_clinic_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_template" ADD CONSTRAINT "schedule_template_doctor_clinic_id_fkey" FOREIGN KEY ("doctor_clinic_id") REFERENCES "doctor_clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_exception" ADD CONSTRAINT "schedule_exception_doctor_profile_id_fkey" FOREIGN KEY ("doctor_profile_id") REFERENCES "doctor_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_exception" ADD CONSTRAINT "schedule_exception_doctor_clinic_id_fkey" FOREIGN KEY ("doctor_clinic_id") REFERENCES "doctor_clinic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "slot" ADD CONSTRAINT "slot_doctor_clinic_id_fkey" FOREIGN KEY ("doctor_clinic_id") REFERENCES "doctor_clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "slot" ADD CONSTRAINT "slot_schedule_template_id_fkey" FOREIGN KEY ("schedule_template_id") REFERENCES "schedule_template"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_doctor_profile_id_fkey" FOREIGN KEY ("doctor_profile_id") REFERENCES "doctor_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "appointment_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "slot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_rescheduled_from_fkey" FOREIGN KEY ("rescheduled_from") REFERENCES "appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_event" ADD CONSTRAINT "appointment_event_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_doctor_profile_id_fkey" FOREIGN KEY ("doctor_profile_id") REFERENCES "doctor_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entry" ADD CONSTRAINT "waitlist_entry_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entry" ADD CONSTRAINT "waitlist_entry_doctor_profile_id_fkey" FOREIGN KEY ("doctor_profile_id") REFERENCES "doctor_profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_rule" ADD CONSTRAINT "reminder_rule_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
