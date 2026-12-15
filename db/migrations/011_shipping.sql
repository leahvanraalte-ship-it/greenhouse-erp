-- Shipping an order: how many plugs of each line went out, and when.
-- A line can ship in parts (partial shipments); each part is one row.
-- The lots the plugs came from get a "shipped" tray log line pointing back here.
CREATE TABLE line_shipments (
  id             SERIAL PRIMARY KEY,
  order_line_id  INTEGER NOT NULL REFERENCES order_lines(id),
  shipped_on     DATE NOT NULL,
  plugs          NUMERIC(10,1) NOT NULL CHECK (plugs > 0),
  notes          TEXT,
  created_by     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON line_shipments (order_line_id);

ALTER TABLE lot_events ADD COLUMN line_shipment_id INTEGER REFERENCES line_shipments(id);
