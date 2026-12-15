-- Lot records: transplant steps, a tray log, and where each lot came from.
--
-- A lot starts in one size (lots.initial_size, lots.flats, lots.start_per_cell).
-- Each transplant / upsize is a step (usually one: 128 -> 38; sometimes two, or 72 -> 38).
-- When only part of a lot is transplanted, that part becomes its own lot
-- (lots.parent_lot_id), so every lot always has one current size.
-- Trays leaving or moving (shipped, dumped, potted up, moved, counted) go in the
-- tray log. Trays left = trays at the latest step + the log's changes since then.
--
-- The older single-upsize columns (upsize_on, upsize_size, upsize_flats,
-- trays_remaining, location_id, per_cell) are kept filled in from the steps and
-- the log, so screens that read them keep working.

ALTER TABLE lots ADD COLUMN parent_lot_id INTEGER REFERENCES lots(id);
-- Where an imported lot came from, e.g. "Master Records 2026-27 / Prop Data row 123".
-- Unique, so importing the same rows again cannot make duplicates.
ALTER TABLE lots ADD COLUMN source_ref TEXT UNIQUE;
-- Seeds / cuttings per cell when the lot was started (lots.per_cell = per plug now).
ALTER TABLE lots ADD COLUMN start_per_cell NUMERIC(6,2);
UPDATE lots SET start_per_cell = per_cell;

CREATE TABLE lot_steps (
  id           SERIAL PRIMARY KEY,
  lot_id       INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  step_no      INTEGER NOT NULL,                 -- 1 = first transplant, 2 = second ...
  done_on      DATE NOT NULL,
  from_size    TEXT,
  to_size      TEXT NOT NULL,
  trays_used   NUMERIC(8,2),                     -- trays of the old size used up
  trays        NUMERIC(8,2) NOT NULL,            -- trays of the new size made
  per_cell     NUMERIC(6,2),                     -- plants per plug after this step
  location_id  INTEGER REFERENCES locations(id),
  notes        TEXT,
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (lot_id, step_no)
);

CREATE TABLE lot_events (
  id              SERIAL PRIMARY KEY,
  lot_id          INTEGER NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  happened_on     DATE NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('shipped', 'dumped', 'potted up', 'moved', 'counted', 'split off', 'other')),
  stage           INTEGER NOT NULL DEFAULT 0,      -- step_no the lot was at (0 = before any transplant)
  trays           NUMERIC(8,2),                    -- as entered (trays shipped, or the count)
  trays_change    NUMERIC(8,2) NOT NULL DEFAULT 0, -- effect on trays left (-3 shipped, -1 after a recount ...)
  location_id     INTEGER REFERENCES locations(id),-- moved to
  order_line_id   INTEGER REFERENCES order_lines(id), -- shipped for (later filled by invoicing)
  related_lot_id  INTEGER REFERENCES lots(id),     -- split off: the new lot
  notes           TEXT,
  created_by      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ON lot_steps (lot_id);
CREATE INDEX ON lot_events (lot_id);
CREATE INDEX ON lots (parent_lot_id);

-- Lots already upsized become step 1.
INSERT INTO lot_steps (lot_id, step_no, done_on, from_size, to_size, trays, per_cell, created_by)
SELECT id, 1, COALESCE(upsize_on, started_on, CURRENT_DATE), initial_size, upsize_size,
       COALESCE(upsize_flats, flats, 0), per_cell, 'import'
FROM lots WHERE upsize_size IS NOT NULL;

-- Trays already used up (trays left lower than trays made) become one log line.
INSERT INTO lot_events (lot_id, happened_on, kind, stage, trays_change, notes, created_by)
SELECT id, COALESCE(saleable_on, upsize_on, started_on, CURRENT_DATE), 'other',
       CASE WHEN upsize_size IS NOT NULL THEN 1 ELSE 0 END,
       trays_remaining - COALESCE(CASE WHEN upsize_size IS NOT NULL THEN upsize_flats END, flats),
       'Trays used up before the app (from Master Records)', 'import'
FROM lots
WHERE trays_remaining > 0
  AND trays_remaining < COALESCE(CASE WHEN upsize_size IS NOT NULL THEN upsize_flats END, flats);
