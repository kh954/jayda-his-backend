-- Part E (E8): one stay per visit, and bed_status_event / patient_merge_log are immutable.

-- 1. stay.visit_id becomes unique (replaces the plain index).
DROP INDEX "stay_visit_id_idx";
CREATE UNIQUE INDEX "stay_visit_id_key" ON "stay"("visit_id");

-- 2. Append-only tables. prevent_modification() was created in the audit_event migration.
CREATE TRIGGER bed_status_event_no_update_delete
  BEFORE UPDATE OR DELETE ON "bed_status_event"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER bed_status_event_no_truncate
  BEFORE TRUNCATE ON "bed_status_event"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER patient_merge_log_no_update_delete
  BEFORE UPDATE OR DELETE ON "patient_merge_log"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER patient_merge_log_no_truncate
  BEFORE TRUNCATE ON "patient_merge_log"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();
