-- login_attempt is append-only, like audit_event.
-- Uses the prevent_modification() function created in 20261202030000_block_updates_on_audit_event.

CREATE TRIGGER login_attempt_no_update_delete
  BEFORE UPDATE OR DELETE ON "login_attempt"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER login_attempt_no_truncate
  BEFORE TRUNCATE ON "login_attempt"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();
