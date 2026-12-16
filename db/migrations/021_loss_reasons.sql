-- Why trays were dumped (or lost): every new "dumped" line in the tray log carries a reason,
-- so losses can be added up later by cause. Older lines stay without one.
-- The list lives in shared/lossReasons.ts; keep the two in step.
ALTER TABLE lot_events ADD COLUMN loss_reason TEXT
  CHECK (loss_reason IN ('disease', 'pests', 'heat or cold', 'no take', 'cleanup', 'other'));
