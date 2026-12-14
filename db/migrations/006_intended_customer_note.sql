-- Master Records' "Intended customer" is a loose reference, not an allocation.
-- Keep it as a note on the lot; people decide the allocations themselves.
ALTER TABLE lots ADD COLUMN intended_customer TEXT;
UPDATE lots SET check_reason = 'Ready to sell in Master Records, but trays left is 0 there: still on the floor, or all gone?'
 WHERE check_reason LIKE 'Saleable date set%';
