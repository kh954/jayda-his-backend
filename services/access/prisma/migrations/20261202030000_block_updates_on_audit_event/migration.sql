-- Blocks UPDATE, DELETE and TRUNCATE on append-only tables.
-- Paste this into a migration created with:  npx prisma migrate dev --create-only --name block_updates_on_audit_event
-- For other immutable tables of your service (stock_ledger, charge, payment ...) add one more
-- "CREATE TRIGGER" block per table, using the same function. Corrections are NEW rows with reversal_of.

CREATE OR REPLACE FUNCTION prevent_modification() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_event_no_update_delete
  BEFORE UPDATE OR DELETE ON "audit_event"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER audit_event_no_truncate
  BEFORE TRUNCATE ON "audit_event"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();
