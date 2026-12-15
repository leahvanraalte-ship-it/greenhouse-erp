-- Lead times: the history from Leah's Lead Time Database.xlsm, kept in the app.
-- Finished lots (started, then saleable) are read live from the lots table and added
-- to these records when start-by dates are worked out, so nothing is entered twice.

CREATE TABLE lead_time_records (
  id              SERIAL PRIMARY KEY,
  source_ref      TEXT NOT NULL UNIQUE,        -- "LTD 20260827_133916_00004" (RecordID in the workbook)
  record_hash     TEXT,                        -- same rule as the workbook, to skip a lot already here
  source_file     TEXT,                        -- the Master Records file the workbook imported it from
  source_row      INTEGER,
  plant_id        INTEGER,                     -- matched app plant; re-matched on every import (no link, so re-imports never wipe it)
  plant_name_raw  TEXT NOT NULL,               -- name in the workbook (its canonical name)
  genus           TEXT NOT NULL,
  species         TEXT NOT NULL,               -- UNSPECIFIED when the name has no species
  cultivar        TEXT NOT NULL DEFAULT '',
  method          TEXT NOT NULL CHECK (method IN ('Seed', 'Cuttings', 'Split')),
  initial_size    TEXT,
  final_size      TEXT,
  effective_size  TEXT NOT NULL,               -- final size if transplanted, else the starting size
  started_on      DATE NOT NULL,
  saleable_on     DATE,
  lead_days       NUMERIC(8,2) NOT NULL CHECK (lead_days > 0),
  supplier        TEXT,
  imported_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX lead_time_records_genus ON lead_time_records (lower(genus));

-- Records someone chose to leave out of the calculations (bad dates, odd crop ...).
-- ref is "LTD <RecordID>" for history or "lot <id>" for a lot, so it survives re-imports.
CREATE TABLE lead_time_exclusions (
  ref         TEXT PRIMARY KEY,
  reason      TEXT,
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
