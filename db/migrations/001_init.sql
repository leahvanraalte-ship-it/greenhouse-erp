-- Greenhouse ERP: first schema (plugs core).
-- Plain, standard SQL on PostgreSQL so the database can move between
-- the company server and a cloud host without changes.

-- ---------- Master lists (entered once, picked everywhere) ----------

CREATE TABLE plants (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,          -- "Genus species- Cultivar"
  genus       TEXT NOT NULL,
  is_native   BOOLEAN NOT NULL DEFAULT FALSE, -- shown as info, never part of the name
  notes       TEXT,
  active      BOOLEAN NOT NULL DEFAULT TRUE
);

-- Every old spelling found in past files, pointing at the one plant it means.
CREATE TABLE plant_aliases (
  alias     TEXT PRIMARY KEY,
  plant_id  INTEGER NOT NULL REFERENCES plants(id)
);

CREATE TABLE customers (
  id      SERIAL PRIMARY KEY,
  name    TEXT NOT NULL UNIQUE,
  kind    TEXT NOT NULL DEFAULT 'customer'
          CHECK (kind IN ('customer', 'internal', 'marker')), -- marker = "Orders", "Stock"
  notes   TEXT,
  active  BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE suppliers (
  id         SERIAL PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE,   -- Jel, Darwin, MP ...
  full_name  TEXT NOT NULL,
  notes      TEXT,
  active     BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE locations (
  id           SERIAL PRIMARY KEY,
  code         TEXT NOT NULL UNIQUE, -- P1, R4, C12, Peony Patch
  kind         TEXT NOT NULL,
  holds_plugs  BOOLEAN NOT NULL DEFAULT FALSE,
  notes        TEXT,
  active       BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE app_users (
  id                 SERIAL PRIMARY KEY,
  name               TEXT NOT NULL UNIQUE,
  role               TEXT NOT NULL DEFAULT 'grower'
                     CHECK (role IN ('grower', 'sales', 'manager', 'admin')),
  pesticide_licence  BOOLEAN NOT NULL DEFAULT FALSE,
  active             BOOLEAN NOT NULL DEFAULT TRUE
);

-- ---------- Orders ----------

-- One customer can have many shipments (CBV March, CBV April ...).
CREATE TABLE shipments (
  id           SERIAL PRIMARY KEY,
  customer_id  INTEGER NOT NULL REFERENCES customers(id),
  target_date  DATE NOT NULL,                 -- the working date everyone plans from
  date_kind    TEXT NOT NULL DEFAULT 'not set'
               CHECK (date_kind IN ('fixed', 'window', 'after frost', 'not set')),
  date_note    TEXT,                          -- "In May, in batches"
  status       TEXT NOT NULL DEFAULT 'open'
               CHECK (status IN ('open', 'in progress', 'shipped', 'cancelled')),
  notes        TEXT
);

CREATE TABLE order_lines (
  id                 SERIAL PRIMARY KEY,
  shipment_id        INTEGER NOT NULL REFERENCES shipments(id),
  plant_id           INTEGER REFERENCES plants(id),  -- NULL only while an imported name is unmatched
  plant_name_raw     TEXT,                           -- name as typed in the old file
  size               TEXT NOT NULL,                  -- 38, 50, 72, FLEX ...
  prop_method        TEXT,                           -- s, c, b, sp
  qty_plugs          INTEGER NOT NULL CHECK (qty_plugs >= 0),
  status             TEXT,                           -- s, c, tp ... (current status codes)
  production_notes   TEXT,
  supplier_id        INTEGER REFERENCES suppliers(id),
  supplier_month     DATE,                           -- 1st of the month cuttings arrive
  cancelled          BOOLEAN NOT NULL DEFAULT FALSE
);

-- ---------- Production ----------

CREATE TABLE lots (
  id                  SERIAL PRIMARY KEY,
  lot_code            TEXT NOT NULL UNIQUE,          -- printed on the tag / QR
  plant_id            INTEGER REFERENCES plants(id),
  plant_name_raw      TEXT,
  started_on          DATE,
  method              TEXT CHECK (method IN ('seed', 'cuttings', 'split')),
  supplier_id         INTEGER REFERENCES suppliers(id),
  supplier_month      DATE,                          -- cuttings: arrival month, always shown
  seed_received       TEXT,
  initial_size        TEXT,
  flats               NUMERIC(8,2),
  per_cell            NUMERIC(6,2),
  upsize_on           DATE,
  upsize_size         TEXT,
  upsize_flats        NUMERIC(8,2),
  saleable_on         DATE,
  trays_remaining     NUMERIC(8,2),
  location_id         INTEGER REFERENCES locations(id),
  status              TEXT NOT NULL DEFAULT 'growing'
                      CHECK (status IN ('growing', 'saleable', 'shipped', 'dumped', 'potted up', 'closed')),
  needs_check         BOOLEAN NOT NULL DEFAULT FALSE, -- imported rows whose real state is unknown
  notes               TEXT
);

-- Which lot covers which order line (or which customer / marker, when no line yet).
CREATE TABLE allocations (
  id             SERIAL PRIMARY KEY,
  lot_id         INTEGER NOT NULL REFERENCES lots(id),
  order_line_id  INTEGER REFERENCES order_lines(id),
  customer_id    INTEGER REFERENCES customers(id),
  trays          NUMERIC(8,2),
  notes          TEXT,
  CHECK (order_line_id IS NOT NULL OR customer_id IS NOT NULL)
);

-- ---------- History ----------

-- Every change to orders, lots and allocations: who, when, what and why.
CREATE TABLE change_log (
  id          BIGSERIAL PRIMARY KEY,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_by  TEXT NOT NULL,
  entity      TEXT NOT NULL,        -- 'order_line', 'lot', 'allocation', 'shipment'
  entity_id   INTEGER NOT NULL,
  field       TEXT,
  old_value   TEXT,
  new_value   TEXT,
  reason      TEXT
);

CREATE INDEX ON order_lines (shipment_id);
CREATE INDEX ON order_lines (plant_id);
CREATE INDEX ON lots (plant_id);
CREATE INDEX ON allocations (lot_id);
CREATE INDEX ON allocations (order_line_id);
CREATE INDEX ON change_log (entity, entity_id);
