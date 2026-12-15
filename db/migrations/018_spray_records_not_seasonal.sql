-- Spray (and test) records don't follow plug seasons: they're one ongoing log (Leah, Dec 15 2026).
-- Closing a season must never lock them.
DROP TRIGGER IF EXISTS aa_season_lock ON spray_applications;
DROP FUNCTION IF EXISTS season_lock_spray();
