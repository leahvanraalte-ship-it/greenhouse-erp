-- Leah, Dec 15 2026:
-- * The plug season runs December 1 to November 30 (was Sept 1 to Aug 31). Fall work (September
--   Millgrove plantings, delayed customer jobs) stays with the season it belongs to.
--   "2026-27" = Dec 1, 2026 to Nov 30, 2027.
-- * Closing a season asks the growers to count the plugs left (an inventory) so the app can be
--   reconciled. Each count is a "counted" tray log line on the lot; season_counts keeps which
--   lots were counted for which season, and what the app said before.
-- (Spray and test records never follow seasons: see 018.)
CREATE OR REPLACE FUNCTION season_start_year(d DATE) RETURNS INTEGER AS $$
  SELECT CASE WHEN d IS NULL THEN NULL
              WHEN EXTRACT(MONTH FROM d) >= 12 THEN EXTRACT(YEAR FROM d)::int
              ELSE EXTRACT(YEAR FROM d)::int - 1 END
$$ LANGUAGE sql IMMUTABLE;

CREATE TABLE season_counts (
  id            SERIAL PRIMARY KEY,
  start_year    INTEGER NOT NULL,               -- the season being closed
  lot_id        INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  counted_on    DATE NOT NULL,
  trays_before  NUMERIC(8,2) NOT NULL,          -- what the app said
  trays_counted NUMERIC(8,2) NOT NULL,          -- what was on the floor
  lot_event_id  INTEGER REFERENCES lot_events(id) ON DELETE SET NULL,
  counted_by    TEXT NOT NULL,
  counted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (start_year, lot_id)
);
