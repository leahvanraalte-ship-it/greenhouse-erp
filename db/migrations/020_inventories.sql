-- Two inventories a year (Leah, Dec 15 2026). Inventories aren't tied to closing a season:
-- * mid-September "end of season": count the old plugs, then decide where each leftover goes
--   (allot to a remaining or next-year order, keep, stock plants, dump);
-- * November/December "winter": count the older plugs again; record what moved outside,
--   what became stock plants, what was dumped. The season is closed after this (Dec 1 or later).
-- Each count is a "counted" tray log line on the lot, so the app matches the floor.

-- Plugs that become stock plants leave plug inventory: a tray log kind and a lot status.
ALTER TABLE lots DROP CONSTRAINT lots_status_check;
ALTER TABLE lots ADD CONSTRAINT lots_status_check
  CHECK (status IN ('growing', 'saleable', 'shipped', 'dumped', 'potted up', 'stock plants', 'closed'));
ALTER TABLE lot_events DROP CONSTRAINT lot_events_kind_check;
ALTER TABLE lot_events ADD CONSTRAINT lot_events_kind_check
  CHECK (kind IN ('shipped', 'dumped', 'potted up', 'stock plants', 'moved', 'counted', 'split off', 'other'));

-- A lot's season: the earliest order it's grown for. With no order, its start date, except that
-- lots started from Sept 1 on are next year's crop (next year's growing starts in September),
-- so they count toward the season starting that Dec 1.
CREATE OR REPLACE FUNCTION lot_season_date(lot INTEGER) RETURNS DATE AS $$
  SELECT COALESCE(
    (SELECT MIN(s.target_date) FROM allocations a JOIN order_lines l ON l.id = a.order_line_id
       JOIN shipments s ON s.id = l.shipment_id WHERE a.lot_id = lot),
    (SELECT CASE WHEN EXTRACT(MONTH FROM started_on) BETWEEN 9 AND 11
                 THEN make_date(EXTRACT(YEAR FROM started_on)::int, 12, 1) ELSE started_on END
       FROM lots WHERE id = lot))
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION lot_locked(lot INTEGER) RETURNS BOOLEAN AS $$
  SELECT EXISTS (SELECT 1 FROM lots WHERE id = lot AND status IN ('shipped', 'dumped', 'potted up', 'stock plants', 'closed'))
     AND season_closed(lot_season_date(lot))
$$ LANGUAGE sql STABLE;

CREATE TABLE inventories (
  id           SERIAL PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('end of season', 'winter', 'other')),
  start_year   INTEGER NOT NULL,     -- the season it's for: lots of this season and older are counted
  name         TEXT NOT NULL,        -- "2026-27 end of season"
  started_on   DATE NOT NULL,
  started_by   TEXT NOT NULL,
  finished_at  TIMESTAMPTZ,
  finished_by  TEXT,
  notes        TEXT
);

CREATE TABLE inventory_counts (
  id            SERIAL PRIMARY KEY,
  inventory_id  INTEGER NOT NULL REFERENCES inventories(id) ON DELETE CASCADE,
  lot_id        INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  counted_on    DATE NOT NULL,
  trays_before  NUMERIC(8,2) NOT NULL,   -- what the app said
  trays_counted NUMERIC(8,2) NOT NULL,   -- what was on the floor
  lot_event_id  INTEGER REFERENCES lot_events(id) ON DELETE SET NULL,
  counted_by    TEXT NOT NULL,
  counted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (inventory_id, lot_id)
);

-- Counts taken by the first version (one count per season) move into an inventory of their own.
INSERT INTO inventories (kind, start_year, name, started_on, started_by)
SELECT 'other', start_year, season_label(start_year) || ' count', MIN(counted_on), MIN(counted_by)
FROM season_counts GROUP BY start_year;
INSERT INTO inventory_counts (inventory_id, lot_id, counted_on, trays_before, trays_counted, lot_event_id, counted_by, counted_at)
SELECT i.id, c.lot_id, c.counted_on, c.trays_before, c.trays_counted, c.lot_event_id, c.counted_by, c.counted_at
FROM season_counts c JOIN inventories i ON i.start_year = c.start_year;
DROP TABLE season_counts;
