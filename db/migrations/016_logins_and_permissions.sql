-- Logins and role permissions (Leah, Dec 15 2026).
-- Each person signs in with their own username and password (made in the app,
-- not Microsoft 365). Each person has one role; each role has a setting for every
-- item on the permissions list (server/src/permissions.ts holds the list and the
-- starting values; role_permissions keeps only what the Owner or Administrator changed).

-- ---------- roles ----------
ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_role_check;
UPDATE app_users SET role = CASE role WHEN 'admin' THEN 'administrator' WHEN 'manager' THEN 'grower' ELSE role END;
ALTER TABLE app_users ADD CONSTRAINT app_users_role_check
  CHECK (role IN ('administrator', 'owner', 'grower', 'sales', 'staff'));

-- ---------- accounts ----------
ALTER TABLE app_users
  ADD COLUMN username             TEXT,
  ADD COLUMN password_hash        TEXT,       -- scrypt; never the password itself
  ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN password_set_at      TIMESTAMPTZ,
  ADD COLUMN created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN created_by           TEXT;

-- The people Leah listed: Leah Administrator, Hannah Grower, Andrea Sales, Brian Staff,
-- James Owner (early access), Cathy Owner (switched off until she needs it).
-- Older records keep the name they were saved with ("Sales" stays "Sales" on them).
UPDATE app_users SET name = 'Andrea' WHERE name = 'Sales' AND NOT EXISTS (SELECT 1 FROM app_users WHERE name = 'Andrea');
UPDATE app_users SET role = 'grower' WHERE name = 'Hannah';
UPDATE app_users SET role = 'owner', pesticide_licence = TRUE WHERE name = 'James';
UPDATE app_users SET role = 'staff' WHERE name = 'Brian';
UPDATE app_users SET role = 'administrator' WHERE name = 'Leah';
INSERT INTO app_users (name, role, pesticide_licence, active) VALUES ('Cathy', 'owner', FALSE, FALSE)
ON CONFLICT (name) DO NOTHING;
UPDATE app_users SET username = lower(name) WHERE username IS NULL;
ALTER TABLE app_users ALTER COLUMN username SET NOT NULL;
CREATE UNIQUE INDEX app_users_username ON app_users (lower(username));

-- ---------- signed-in sessions ----------
-- The browser holds a random token in a cookie; only its hash is kept here.
CREATE TABLE sessions (
  token_hash    TEXT PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES app_users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL,
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at      TIMESTAMPTZ,
  ended_how     TEXT,                    -- 'signed out', 'switched off', 'password changed'
  ip            TEXT,
  user_agent    TEXT
);
CREATE INDEX ON sessions (user_id);

-- Every sign-in, failed sign-in and sign-out (item 48, sign-in history).
CREATE TABLE sign_in_log (
  id          BIGSERIAL PRIMARY KEY,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  username    TEXT,
  user_id     INTEGER REFERENCES app_users(id),
  outcome     TEXT NOT NULL,             -- 'signed in', 'wrong password', 'unknown user', 'switched off', 'signed out', 'switched to', 'timed out'
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX ON sign_in_log (at DESC);

-- ---------- permissions ----------
CREATE TABLE role_permissions (
  role        TEXT NOT NULL CHECK (role IN ('administrator', 'grower', 'sales', 'staff')),
  item        TEXT NOT NULL,
  level       TEXT NOT NULL CHECK (level IN ('edit', 'view', 'none', 'yes', 'no')),
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_by  TEXT NOT NULL,
  PRIMARY KEY (role, item)
);

-- How long a sign-in lasts before the app asks for the password again.
INSERT INTO app_settings (key, value) VALUES ('session_hours', '12') ON CONFLICT (key) DO NOTHING;

-- ---------- spray records are never really deleted ----------
-- "Delete" keeps the record, shows it shaded red, with the reason (Leah, Dec 15).
ALTER TABLE spray_applications
  ADD COLUMN removed_at     TIMESTAMPTZ,
  ADD COLUMN removed_by     TEXT,
  ADD COLUMN removed_reason TEXT;
