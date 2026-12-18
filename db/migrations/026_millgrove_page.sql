-- The Millgrove page (Leah, Dec 18 2026): replaces the "Millgrove 2027" sheet in Liner Sales.
-- One row per plant (and finished product, when one plant has two, e.g. Perovskia 1gal and 2gal)
-- per plug season, listed whether or not it has amounts yet (quantities often come later). The monthly amounts themselves stay Millgrove order lines (size FLEX, the 1st of
-- each month), so Plug Program, To do and Allocate work on them as before.
CREATE TABLE millgrove_plants (
  id               SERIAL PRIMARY KEY,
  season           INTEGER NOT NULL,                 -- plug season start year (Dec 1)
  plant_id         INTEGER NOT NULL REFERENCES plants(id),
  product          TEXT NOT NULL DEFAULT '',         -- only when a plant has more than one row: '1gal', '2gal'
  per_plug         NUMERIC(4,1) CHECK (per_plug > 0),-- plants per gallon when this row differs from the plant's FLEX #/
  est_qty          INTEGER CHECK (est_qty >= 0),     -- rough number for the whole year (gallons)
  est_word         TEXT CHECK (est_word IN ('STOCK', 'TBS', '??')), -- STOCK: enough stock, not grown; TBS: dividing gallons in winter; ??: unsure
  planning_notes   TEXT,
  production_notes TEXT,
  supplier_note    TEXT,                             -- e.g. "Darwin Oct."
  row_version      INTEGER NOT NULL DEFAULT 1,
  UNIQUE (season, plant_id, product)
);
CREATE TRIGGER millgrove_plants_version BEFORE UPDATE ON millgrove_plants FOR EACH ROW EXECUTE FUNCTION bump_row_version();

-- "Flag things that have been changed until someone deals with it": a Millgrove amount changed
-- after it was first entered keeps what it was before, who changed it and when, until someone
-- presses "Dealt with".
ALTER TABLE order_lines ADD COLUMN changed_from INTEGER;
ALTER TABLE order_lines ADD COLUMN changed_at TIMESTAMPTZ;
ALTER TABLE order_lines ADD COLUMN changed_by TEXT;

-- Which Millgrove row a monthly amount belongs to (two rows of one plant, e.g. 1gal and 2gal, stay apart).
ALTER TABLE order_lines ADD COLUMN millgrove_row_id INTEGER REFERENCES millgrove_plants(id) ON DELETE SET NULL;

-- Millgrove amounts already in the app get their row (the rough number, notes and plants with
-- no amounts come from the sheet on the next import).
INSERT INTO millgrove_plants (season, plant_id)
SELECT DISTINCT season_start_year(s.target_date), l.plant_id
  FROM order_lines l JOIN shipments s ON s.id = l.shipment_id JOIN customers c ON c.id = s.customer_id
 WHERE c.kind = 'internal' AND l.plant_id IS NOT NULL
ON CONFLICT DO NOTHING;
UPDATE order_lines l SET millgrove_row_id = m.id
  FROM shipments s, customers c, millgrove_plants m
 WHERE s.id = l.shipment_id AND c.id = s.customer_id AND c.kind = 'internal'
   AND m.season = season_start_year(s.target_date) AND m.plant_id = l.plant_id AND m.product = ''
   AND l.millgrove_row_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM plug_seasons ps WHERE ps.start_year = m.season AND ps.closed_at IS NOT NULL); -- closed seasons stay locked
