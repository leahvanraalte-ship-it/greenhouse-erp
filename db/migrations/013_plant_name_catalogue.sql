-- Plant name catalogue: every other name a plant has gone by, so history follows the
-- plant when its accepted name changes or when old records spell it differently.
--   kind 'former name' = a name that used to be the accepted one (renamed since)
--        'spelling'    = a variant or misspelling found in records
--        'synonym'     = another valid name (botanical synonym, trade name)
-- Inactive rows are kept (with who/when/why) instead of being deleted.
ALTER TABLE plant_aliases ADD COLUMN id SERIAL UNIQUE;
ALTER TABLE plant_aliases ADD COLUMN kind text NOT NULL DEFAULT 'spelling' CHECK (kind IN ('former name', 'spelling', 'synonym'));
ALTER TABLE plant_aliases ADD COLUMN source text;
ALTER TABLE plant_aliases ADD COLUMN approved_on timestamptz;
ALTER TABLE plant_aliases ADD COLUMN approved_by text;
ALTER TABLE plant_aliases ADD COLUMN notes text;
ALTER TABLE plant_aliases ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE plant_aliases ADD COLUMN deactivated_on timestamptz;
ALTER TABLE plant_aliases ADD COLUMN deactivated_by text;
ALTER TABLE plant_aliases ADD COLUMN deactivated_reason text;
UPDATE plant_aliases SET source = 'Master lists Name map' WHERE source IS NULL;
-- A merged plant points at the plant it was merged into.
ALTER TABLE plants ADD COLUMN merged_into integer REFERENCES plants(id);
