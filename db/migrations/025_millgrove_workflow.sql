-- Millgrove in the order-to-work workflow (Leah, Dec 18 2026).
-- 1. "Double up": Millgrove plugs in 72s often go 2 per gallon. An allotment to an order line
--    stores plugs of that line covered (for Millgrove, gallons); per_unit says how many plugs of
--    the lot each of those takes (2 = doubled up). The line only counts as covered once double
--    the plugs are allotted.
ALTER TABLE allocations ADD COLUMN per_unit NUMERIC(4,1) NOT NULL DEFAULT 1 CHECK (per_unit > 0);
-- 2. A to-do job can cover customer orders and Millgrove together. internal_plants is the part
--    of the job meant for Millgrove, so "What needs starting" doesn't count it against customers.
ALTER TABLE tasks ADD COLUMN internal_plants NUMERIC(10,1);
