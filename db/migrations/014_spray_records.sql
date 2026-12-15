-- Spray records: the pesticide application log (replaces CURRENT Spray Record Keeping.xlsx).
-- One application = one tank (or drench / irrigation run) on one day. A tank mix has
-- several products. Old rows from the spreadsheet keep their text exactly as written.

-- Products used: name, PCP number, resistance group and the usual rate.
CREATE TABLE spray_products (
  id              SERIAL PRIMARY KEY,
  name            TEXT NOT NULL UNIQUE,
  pcp_number      TEXT,                 -- Pest Control Products registration number
  group_code      TEXT,                 -- IRAC / FRAC / HRAC group, e.g. 4A, M5, BM02
  -- What it's for, so group rotation compares like with like
  -- (group 4 means different things for insecticides and fungicides).
  kind            TEXT NOT NULL DEFAULT 'other'
                  CHECK (kind IN ('insects and mites', 'diseases', 'weeds', 'growth regulator', 'other')),
  label_rate      TEXT,                 -- as on the label, e.g. "45 mL/100 L"
  re_entry_hours  NUMERIC(6,1),
  notes           TEXT,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      TEXT
);

CREATE TABLE spray_applications (
  id              SERIAL PRIMARY KEY,
  row_version     INTEGER NOT NULL DEFAULT 1,
  applied_on      DATE NOT NULL,
  start_time      TIME,
  method          TEXT NOT NULL DEFAULT 'spray'
                  CHECK (method IN ('spray', 'spot spray', 'drench', 'through irrigation', 'other')),
  water_litres    NUMERIC(8,1),         -- total water (tank) volume
  target          TEXT,                 -- pest or disease
  location_note   TEXT,                 -- "everything except hostas", or the old free text
  re_entry_hours  NUMERIC(6,1),
  re_entry_note   TEXT,                 -- old text such as "not given"
  applicators     TEXT[] NOT NULL DEFAULT '{}',
  -- The licensed person responsible when the applicators aren't licensed.
  licensed_by     TEXT,
  notes           TEXT,                 -- how well it worked, follow-up
  source_ref      TEXT UNIQUE,          -- spreadsheet row, so the import never doubles up
  needs_check     BOOLEAN NOT NULL DEFAULT FALSE,
  check_reason    TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      TEXT
);

-- Products in the tank. What was written at the time is kept even if the product list changes.
CREATE TABLE spray_mix (
  id              SERIAL PRIMARY KEY,
  application_id  INTEGER NOT NULL REFERENCES spray_applications(id) ON DELETE CASCADE,
  position        INTEGER NOT NULL DEFAULT 1,
  product_id      INTEGER NOT NULL REFERENCES spray_products(id),
  pcp_number      TEXT,
  group_code      TEXT,
  rate            TEXT,                 -- e.g. "45 mL/100 L"
  amount          TEXT                  -- amount of product used, e.g. "90 mL"
);

-- Where it went, from the locations list (old rows also keep their text in location_note).
CREATE TABLE spray_locations (
  application_id  INTEGER NOT NULL REFERENCES spray_applications(id) ON DELETE CASCADE,
  location_id     INTEGER NOT NULL REFERENCES locations(id),
  PRIMARY KEY (application_id, location_id)
);

CREATE INDEX ON spray_applications (applied_on);
CREATE INDEX ON spray_mix (application_id);
CREATE INDEX ON spray_mix (product_id);
