-- Two people editing the same thing: every record people edit carries a version number
-- that goes up by one on each change. A screen sends the version it loaded; if the record
-- changed in the meantime the save is stopped and the person is told who changed it.

ALTER TABLE order_lines ADD COLUMN row_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE shipments   ADD COLUMN row_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lots        ADD COLUMN row_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tasks       ADD COLUMN row_version INTEGER NOT NULL DEFAULT 1;

CREATE FUNCTION bump_row_version() RETURNS trigger AS $$
BEGIN
  -- A save that changes nothing keeps the same version.
  IF ROW(NEW.*) IS NOT DISTINCT FROM ROW(OLD.*) THEN RETURN NEW; END IF;
  NEW.row_version := OLD.row_version + 1;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER order_lines_version BEFORE UPDATE ON order_lines FOR EACH ROW EXECUTE FUNCTION bump_row_version();
CREATE TRIGGER shipments_version   BEFORE UPDATE ON shipments   FOR EACH ROW EXECUTE FUNCTION bump_row_version();
CREATE TRIGGER lots_version        BEFORE UPDATE ON lots        FOR EACH ROW EXECUTE FUNCTION bump_row_version();
CREATE TRIGGER tasks_version       BEFORE UPDATE ON tasks       FOR EACH ROW EXECUTE FUNCTION bump_row_version();

-- A lot also counts as changed when its allotments, transplant steps or tray log change.
CREATE FUNCTION touch_lot() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.lot_id IS NOT NULL THEN
    UPDATE lots SET row_version = row_version + 1 WHERE id = OLD.lot_id;
  END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.lot_id IS DISTINCT FROM OLD.lot_id) THEN
    UPDATE lots SET row_version = row_version + 1 WHERE id = NEW.lot_id;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER allocations_touch_lot AFTER INSERT OR UPDATE OR DELETE ON allocations FOR EACH ROW EXECUTE FUNCTION touch_lot();
CREATE TRIGGER lot_steps_touch_lot   AFTER INSERT OR UPDATE OR DELETE ON lot_steps   FOR EACH ROW EXECUTE FUNCTION touch_lot();
CREATE TRIGGER lot_events_touch_lot  AFTER INSERT OR UPDATE OR DELETE ON lot_events  FOR EACH ROW EXECUTE FUNCTION touch_lot();
