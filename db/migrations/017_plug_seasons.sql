-- Plug seasons (Leah, Dec 15 2026): a season runs Sept 1 to Aug 31, labelled "2026-27".
-- All seasons stay in this one database (Leah chose this). Each record's season comes from
-- its own date, so nothing stores a season column. A season is "closed" by the Owner or
-- Administrator after it ends: its finished records become read-only. Anything still open
-- (orders not fully shipped, lots with trays on the floor, planned to-dos) carries forward
-- and stays editable. Closing can be undone (reopen); both are logged in change_log.

CREATE TABLE plug_seasons (
  start_year  INTEGER PRIMARY KEY,           -- 2026 = the 2026-27 season
  closed_at   TIMESTAMPTZ,                   -- NULL = open
  closed_by   TEXT,
  summary     JSONB,                         -- totals saved when it was closed (by customer, variety, genus)
  notes       TEXT
);

CREATE FUNCTION season_start_year(d DATE) RETURNS INTEGER AS $$
  SELECT CASE WHEN d IS NULL THEN NULL
              WHEN EXTRACT(MONTH FROM d) >= 9 THEN EXTRACT(YEAR FROM d)::int
              ELSE EXTRACT(YEAR FROM d)::int - 1 END
$$ LANGUAGE sql IMMUTABLE;

CREATE FUNCTION season_label(start_year INTEGER) RETURNS TEXT AS $$
  SELECT start_year || '-' || lpad(((start_year + 1) % 100)::text, 2, '0')
$$ LANGUAGE sql IMMUTABLE;

CREATE FUNCTION season_closed(d DATE) RETURNS BOOLEAN AS $$
  SELECT d IS NOT NULL AND EXISTS (SELECT 1 FROM plug_seasons WHERE start_year = season_start_year(d) AND closed_at IS NOT NULL)
$$ LANGUAGE sql STABLE;

-- ---------- what counts as finished, and which season it is in ----------

CREATE FUNCTION line_shipped(line_id INTEGER) RETURNS NUMERIC AS $$
  SELECT COALESCE(SUM(plugs), 0) FROM line_shipments WHERE order_line_id = line_id
$$ LANGUAGE sql STABLE;

-- An order line is locked when its ship date is in a closed season and it is finished
-- (cancelled or fully shipped).
CREATE FUNCTION order_line_locked(line_id INTEGER) RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM order_lines l JOIN shipments s ON s.id = l.shipment_id
    WHERE l.id = line_id AND season_closed(s.target_date)
      AND (l.cancelled OR line_shipped(l.id) >= l.qty_plugs))
$$ LANGUAGE sql STABLE;

-- A lot's season: the earliest ship date of the orders it's grown for, else its start date.
CREATE FUNCTION lot_season_date(lot INTEGER) RETURNS DATE AS $$
  SELECT COALESCE(
    (SELECT MIN(s.target_date) FROM allocations a JOIN order_lines l ON l.id = a.order_line_id
       JOIN shipments s ON s.id = l.shipment_id WHERE a.lot_id = lot),
    (SELECT started_on FROM lots WHERE id = lot))
$$ LANGUAGE sql STABLE;

-- A lot is locked when it is finished (shipped, dumped, potted up, closed) and its season is closed.
CREATE FUNCTION lot_locked(lot INTEGER) RETURNS BOOLEAN AS $$
  SELECT EXISTS (SELECT 1 FROM lots WHERE id = lot AND status IN ('shipped', 'dumped', 'potted up', 'closed'))
     AND season_closed(lot_season_date(lot))
$$ LANGUAGE sql STABLE;

-- ---------- the lock ----------
-- The import (and a database admin) can switch it off for one transaction with
--   SET LOCAL app.season_lock = 'off'
-- Renaming or merging a plant still works on locked records (only plant_id changes).

CREATE FUNCTION season_lock_off() RETURNS BOOLEAN AS $$
  SELECT COALESCE(current_setting('app.season_lock', true), '') = 'off'
$$ LANGUAGE sql STABLE;

CREATE FUNCTION raise_season_locked(what TEXT, d DATE) RETURNS VOID AS $$
BEGIN
  RAISE EXCEPTION '% is in the % plug season, which is closed. The Owner can reopen the season if this needs fixing.', what, season_label(season_start_year(d))
    USING ERRCODE = 'SL001';
END $$ LANGUAGE plpgsql;

-- Only a different plant (rename/merge) or version number? Then it's allowed.
CREATE FUNCTION only_plant_changed(o JSONB, n JSONB) RETURNS BOOLEAN AS $$
  SELECT (o - 'plant_id' - 'plant_name_raw' - 'row_version') = (n - 'plant_id' - 'plant_name_raw' - 'row_version')
$$ LANGUAGE sql IMMUTABLE;

CREATE FUNCTION season_lock_order_lines() RETURNS trigger AS $$
DECLARE d DATE;
BEGIN
  IF season_lock_off() THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT target_date INTO d FROM shipments WHERE id = NEW.shipment_id;
    IF season_closed(d) THEN PERFORM raise_season_locked('This ship date', d); END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND only_plant_changed(to_jsonb(OLD), to_jsonb(NEW)) THEN RETURN NEW; END IF;
  IF order_line_locked(OLD.id) THEN
    SELECT target_date INTO d FROM shipments WHERE id = OLD.shipment_id;
    PERFORM raise_season_locked('This order line', d);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.shipment_id <> OLD.shipment_id THEN
    SELECT target_date INTO d FROM shipments WHERE id = NEW.shipment_id;
    IF season_closed(d) THEN PERFORM raise_season_locked('That ship date', d); END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE FUNCTION season_lock_shipments() RETURNS trigger AS $$
BEGIN
  IF season_lock_off() THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND season_closed(NEW.target_date)
     AND (TG_OP = 'INSERT' OR NEW.target_date IS DISTINCT FROM OLD.target_date) THEN
    PERFORM raise_season_locked('That ship date', NEW.target_date);
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') AND season_closed(OLD.target_date)
     AND NOT EXISTS (SELECT 1 FROM order_lines l WHERE l.shipment_id = OLD.id AND NOT order_line_locked(l.id)) THEN
    PERFORM raise_season_locked('This shipment', OLD.target_date);
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE FUNCTION season_lock_line_children() RETURNS trigger AS $$
DECLARE r RECORD;
BEGIN
  IF season_lock_off() THEN RETURN COALESCE(NEW, OLD); END IF;
  r := COALESCE(NEW, OLD);
  IF r.order_line_id IS NOT NULL AND order_line_locked(r.order_line_id) THEN
    PERFORM raise_season_locked('This order line', (SELECT s.target_date FROM order_lines l JOIN shipments s ON s.id = l.shipment_id WHERE l.id = r.order_line_id));
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE FUNCTION season_lock_lots() RETURNS trigger AS $$
BEGIN
  IF season_lock_off() THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'UPDATE' AND only_plant_changed(to_jsonb(OLD), to_jsonb(NEW)) THEN RETURN NEW; END IF;
  IF lot_locked(OLD.id) THEN PERFORM raise_season_locked('Lot ' || OLD.lot_code, lot_season_date(OLD.id)); END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE FUNCTION season_lock_lot_children() RETURNS trigger AS $$
DECLARE r RECORD;
BEGIN
  IF season_lock_off() THEN RETURN COALESCE(NEW, OLD); END IF;
  r := COALESCE(NEW, OLD);
  IF r.lot_id IS NOT NULL AND lot_locked(r.lot_id) THEN
    PERFORM raise_season_locked('This lot', lot_season_date(r.lot_id));
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE FUNCTION season_lock_allocations() RETURNS trigger AS $$
DECLARE r RECORD;
BEGIN
  IF season_lock_off() THEN RETURN COALESCE(NEW, OLD); END IF;
  r := COALESCE(NEW, OLD);
  IF lot_locked(r.lot_id) THEN PERFORM raise_season_locked('This lot', lot_season_date(r.lot_id)); END IF;
  IF r.order_line_id IS NOT NULL AND order_line_locked(r.order_line_id) THEN
    PERFORM raise_season_locked('This order line', (SELECT s.target_date FROM order_lines l JOIN shipments s ON s.id = l.shipment_id WHERE l.id = r.order_line_id));
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

-- Done or cancelled to-dos from a closed season (by the day they were done, else planned).
CREATE FUNCTION season_lock_tasks() RETURNS trigger AS $$
DECLARE d DATE;
BEGIN
  IF season_lock_off() THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'UPDATE' AND only_plant_changed(to_jsonb(OLD), to_jsonb(NEW)) THEN RETURN NEW; END IF;
  d := COALESCE((OLD.done_at AT TIME ZONE 'America/Toronto')::date, OLD.planned_for);
  IF OLD.status <> 'planned' AND season_closed(d) THEN PERFORM raise_season_locked('This to-do item', d); END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

-- Spray records follow the plug season too (recommended answer; Leah can change this).
CREATE FUNCTION season_lock_spray() RETURNS trigger AS $$
BEGIN
  IF season_lock_off() THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') AND season_closed(OLD.applied_on) THEN PERFORM raise_season_locked('This spray record', OLD.applied_on); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND season_closed(NEW.applied_on) THEN PERFORM raise_season_locked('That spray date', NEW.applied_on); END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

-- "aa_" so they run before the row_version triggers.
CREATE TRIGGER aa_season_lock BEFORE INSERT OR UPDATE OR DELETE ON order_lines FOR EACH ROW EXECUTE FUNCTION season_lock_order_lines();
CREATE TRIGGER aa_season_lock BEFORE INSERT OR UPDATE OR DELETE ON shipments FOR EACH ROW EXECUTE FUNCTION season_lock_shipments();
CREATE TRIGGER aa_season_lock BEFORE INSERT OR UPDATE OR DELETE ON line_shipments FOR EACH ROW EXECUTE FUNCTION season_lock_line_children();
CREATE TRIGGER aa_season_lock BEFORE UPDATE OR DELETE ON lots FOR EACH ROW EXECUTE FUNCTION season_lock_lots();
CREATE TRIGGER aa_season_lock BEFORE INSERT OR UPDATE OR DELETE ON lot_steps FOR EACH ROW EXECUTE FUNCTION season_lock_lot_children();
CREATE TRIGGER aa_season_lock BEFORE INSERT OR UPDATE OR DELETE ON lot_events FOR EACH ROW EXECUTE FUNCTION season_lock_lot_children();
CREATE TRIGGER aa_season_lock BEFORE INSERT OR UPDATE OR DELETE ON allocations FOR EACH ROW EXECUTE FUNCTION season_lock_allocations();
CREATE TRIGGER aa_season_lock BEFORE UPDATE OR DELETE ON tasks FOR EACH ROW EXECUTE FUNCTION season_lock_tasks();
CREATE TRIGGER aa_season_lock BEFORE INSERT OR UPDATE OR DELETE ON spray_applications FOR EACH ROW EXECUTE FUNCTION season_lock_spray();
