-- Why a lot is flagged for checking, shown next to the "check" chip.
ALTER TABLE lots ADD COLUMN check_reason TEXT;
UPDATE lots SET check_reason = 'Saleable date set but no trays left recorded' WHERE needs_check AND check_reason IS NULL;
