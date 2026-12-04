-- Rules Prisma cannot express (hand-written, see AGENTS.md "Prisma 7 specifics").

-- appointment_event is append-only, like audit_event.
-- Uses prevent_modification() from 20261202030000_block_updates_on_audit_event.
CREATE TRIGGER appointment_event_no_update_delete
  BEFORE UPDATE OR DELETE ON "appointment_event"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER appointment_event_no_truncate
  BEFORE TRUNCATE ON "appointment_event"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

-- Sanity checks the API also enforces (last line of defence).
ALTER TABLE "clinic" ADD CONSTRAINT "clinic_default_slot_minutes_check" CHECK ("default_slot_minutes" BETWEEN 5 AND 240);
ALTER TABLE "doctor_clinic" ADD CONSTRAINT "doctor_clinic_consultation_minutes_check" CHECK ("consultation_minutes" BETWEEN 5 AND 240);
ALTER TABLE "appointment_type" ADD CONSTRAINT "appointment_type_duration_minutes_check" CHECK ("duration_minutes" BETWEEN 5 AND 480);
ALTER TABLE "schedule_template" ADD CONSTRAINT "schedule_template_weekday_check" CHECK ("weekday" BETWEEN 1 AND 7);
ALTER TABLE "schedule_template" ADD CONSTRAINT "schedule_template_times_check" CHECK ("end_time" > "start_time");
ALTER TABLE "schedule_template" ADD CONSTRAINT "schedule_template_slot_minutes_check" CHECK ("slot_minutes" BETWEEN 5 AND 240);
ALTER TABLE "schedule_template" ADD CONSTRAINT "schedule_template_max_overbook_check" CHECK ("max_overbook" BETWEEN 0 AND 50);
ALTER TABLE "schedule_template" ADD CONSTRAINT "schedule_template_validity_check" CHECK ("valid_to" IS NULL OR "valid_to" >= "valid_from");
ALTER TABLE "schedule_exception" ADD CONSTRAINT "schedule_exception_dates_check" CHECK ("date_to" >= "date_from");
ALTER TABLE "slot" ADD CONSTRAINT "slot_times_check" CHECK ("ends_at" > "starts_at");
ALTER TABLE "slot" ADD CONSTRAINT "slot_capacity_check" CHECK ("capacity" >= 1);
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_queue_no_check" CHECK ("queue_no" >= 1);
ALTER TABLE "waitlist_entry" ADD CONSTRAINT "waitlist_entry_dates_check" CHECK ("desired_to" >= "desired_from");
ALTER TABLE "reminder_rule" ADD CONSTRAINT "reminder_rule_hours_before_check" CHECK ("hours_before" BETWEEN 1 AND 168);
