-- People who use the app (no passwords yet: the app runs inside the office
-- network, and each person picks their name so the change log says who did what).
INSERT INTO app_users (name, role, pesticide_licence) VALUES
  ('Leah', 'admin', TRUE),
  ('Hannah', 'grower', TRUE),
  ('James', 'grower', FALSE),
  ('Brian', 'grower', FALSE),
  ('Sales', 'sales', FALSE)
ON CONFLICT (name) DO NOTHING;

-- Allocations can now be moved between order lines; keep when each was made.
ALTER TABLE allocations ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE allocations ADD COLUMN created_by TEXT;

ALTER TABLE lots ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE lots ADD COLUMN created_by TEXT;
