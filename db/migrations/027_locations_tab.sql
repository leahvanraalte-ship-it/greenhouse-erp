-- The Locations tab: places can now be added and changed in the app, so they carry a
-- version number like the other records people edit (see 010_row_versions.sql).
ALTER TABLE locations ADD COLUMN row_version INTEGER NOT NULL DEFAULT 1;
CREATE TRIGGER locations_version BEFORE UPDATE ON locations FOR EACH ROW EXECUTE FUNCTION bump_row_version();
