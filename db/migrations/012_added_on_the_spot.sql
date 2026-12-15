-- Plants and customers added while entering an order are flagged so someone can
-- check the spelling later (look-alike names are shown when they're added).
ALTER TABLE plants ADD COLUMN needs_review boolean NOT NULL DEFAULT false;
ALTER TABLE plants ADD COLUMN added_by text;
ALTER TABLE customers ADD COLUMN needs_review boolean NOT NULL DEFAULT false;
ALTER TABLE customers ADD COLUMN added_by text;
