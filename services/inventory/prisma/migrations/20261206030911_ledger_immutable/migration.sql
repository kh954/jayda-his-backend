-- Append-only inventory tables. Uses prevent_modification() from
-- 20261202030000_block_updates_on_audit_event (same style as the audit_event triggers).
-- Corrections are NEW rows with reversal_of; nothing is ever updated or deleted.

CREATE TRIGGER stock_ledger_no_update_delete
  BEFORE UPDATE OR DELETE ON "stock_ledger"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER stock_ledger_no_truncate
  BEFORE TRUNCATE ON "stock_ledger"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER controlled_drug_log_no_update_delete
  BEFORE UPDATE OR DELETE ON "controlled_drug_log"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER controlled_drug_log_no_truncate
  BEFORE TRUNCATE ON "controlled_drug_log"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

-- A ledger row always moves stock.
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_qty_delta_check" CHECK ("qty_delta" <> 0);
