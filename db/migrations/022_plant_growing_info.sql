-- Growing info per plant: the start of a fuller plant database.
-- One row per plant (only plants someone has filled in). Every field is optional.
-- Temperatures are in °C, EC in mS/cm. Hardiness zones are text so "4a" or "4" both fit.
-- Edits are logged in change_log (entity 'plant', field 'growing: ...').
CREATE TABLE plant_growing_info (
  plant_id        INTEGER PRIMARY KEY REFERENCES plants(id),
  ph_min          NUMERIC(3,1),
  ph_max          NUMERIC(3,1),
  ec_min          NUMERIC(4,2),
  ec_max          NUMERIC(4,2),
  day_temp_min    NUMERIC(4,1),
  day_temp_max    NUMERIC(4,1),
  night_temp_min  NUMERIC(4,1),
  night_temp_max  NUMERIC(4,1),
  light           TEXT[] NOT NULL DEFAULT '{}',  -- any of: full sun, part sun, part shade, shade
  zone_min        TEXT,
  zone_max        TEXT,
  notes           TEXT,
  source          TEXT,          -- where the numbers came from, e.g. "pH and EC testing records"
  updated_by      TEXT,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_version     INTEGER NOT NULL DEFAULT 1,
  CHECK (ph_min IS NULL OR ph_max IS NULL OR ph_min <= ph_max),
  CHECK (ec_min IS NULL OR ec_max IS NULL OR ec_min <= ec_max),
  CHECK (day_temp_min IS NULL OR day_temp_max IS NULL OR day_temp_min <= day_temp_max),
  CHECK (night_temp_min IS NULL OR night_temp_max IS NULL OR night_temp_min <= night_temp_max)
);
