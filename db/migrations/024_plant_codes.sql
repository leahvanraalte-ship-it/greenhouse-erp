-- Plant codes (Leah, Dec 17 2026): a short code per plant, built like the SKUs without the
-- size (ECHIMA = Echinacea purpurea- Magnus). New lot codes start with it: ECHIMA-26-007.
-- The app fills codes for plants that don't have one (server/src/plantCodes.ts).
ALTER TABLE plants ADD COLUMN code text UNIQUE;

-- A code that was changed by hand stays here, so no other plant can ever be given it
-- (lots made before the change still carry it) and searching the old code still finds the plant.
CREATE TABLE plant_former_codes (
  code        text PRIMARY KEY,
  plant_id    integer NOT NULL REFERENCES plants(id),
  retired_on  timestamptz NOT NULL DEFAULT now(),
  retired_by  text,
  reason      text
);
