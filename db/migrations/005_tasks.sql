-- To-do lists: seeding, cuttings, splitting and transplanting jobs.
-- A job is planned, then done (which creates the lot, or upsizes it for
-- transplanting) or cancelled.
CREATE TABLE tasks (
  id              SERIAL PRIMARY KEY,
  kind            TEXT NOT NULL CHECK (kind IN ('seeding', 'cuttings', 'splitting', 'transplanting')),
  status          TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'cancelled')),
  plant_id        INTEGER NOT NULL REFERENCES plants(id),
  size            TEXT,                                -- tray size to start in (or to upsize to)
  trays           NUMERIC(8,2),
  per_cell        NUMERIC(6,2),
  planned_for     DATE,                                -- the week it's meant to happen
  supplier_id     INTEGER REFERENCES suppliers(id),
  supplier_month  DATE,                                -- cuttings: arrival month, always shown
  order_line_id   INTEGER REFERENCES order_lines(id),  -- grown for this order line ...
  customer_id     INTEGER REFERENCES customers(id),    -- ... or this customer / Stock / Orders
  source_lot_id   INTEGER REFERENCES lots(id),         -- transplanting: the lot being upsized
  lot_id          INTEGER REFERENCES lots(id),         -- the lot created (or upsized) when done
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      TEXT,
  done_at         TIMESTAMPTZ,
  done_by         TEXT
);
CREATE INDEX ON tasks (kind, status);
CREATE INDEX ON tasks (order_line_id);
