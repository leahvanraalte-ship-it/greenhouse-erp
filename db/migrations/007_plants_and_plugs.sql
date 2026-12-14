-- Counting in plants and plugs instead of trays.

-- Plants per finished plug, by plant and plug size (Plant List Reference).
-- FLEX is Millgrove: flexible on size, but the plants per plug matter.
CREATE TABLE plant_sizes (
  plant_id     INTEGER NOT NULL REFERENCES plants(id),
  size         TEXT NOT NULL,
  prop         TEXT,
  per_seed     NUMERIC(6,2),   -- seedlings per plug when grown from seed
  per_cutting  NUMERIC(6,2),   -- cuttings per plug
  PRIMARY KEY (plant_id, size)
);

ALTER TABLE plants ADD COLUMN category TEXT;            -- Perennial, Grass, Groundcover
ALTER TABLE plants ADD COLUMN take_seed_pct NUMERIC(5,1);    -- expected germination; blank = default
ALTER TABLE plants ADD COLUMN take_cutting_pct NUMERIC(5,1); -- expected rooting; blank = default

CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO app_settings (key, value) VALUES ('take_seed_pct', '90'), ('take_cutting_pct', '100')
ON CONFLICT (key) DO NOTHING;

-- Ways of starting a variety that people have used or saved (1 x 288 at 1 per ...).
CREATE TABLE plant_methods (
  id              SERIAL PRIMARY KEY,
  plant_id        INTEGER NOT NULL REFERENCES plants(id),
  kind            TEXT NOT NULL DEFAULT 'seeding',
  tray_size       TEXT NOT NULL,
  seeds_per_cell  NUMERIC(6,2) NOT NULL,
  created_by      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plant_id, kind, tray_size, seeds_per_cell)
);

-- Allocations to an order line are counted in that order's plugs; trays are kept
-- alongside (plugs / tray size) for the tray views. Allocations set aside for a
-- customer with no order are counted in plants.
ALTER TABLE allocations ADD COLUMN plugs NUMERIC(10,1);
ALTER TABLE allocations ADD COLUMN plants NUMERIC(10,1);
UPDATE allocations a SET plugs = a.trays * l.size::int
  FROM order_lines l WHERE l.id = a.order_line_id AND l.size ~ '^[0-9]+$' AND a.trays IS NOT NULL;

-- Jobs on a list carry the seeds (or cuttings) per cell, and can cover a plant's orders in general.
ALTER TABLE tasks ADD COLUMN covers TEXT;  -- note of what it was meant to cover, e.g. "3 orders, 290 plugs"
