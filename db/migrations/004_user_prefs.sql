-- Each person's saved filters and settings, per screen.
CREATE TABLE user_prefs (
  user_name  TEXT NOT NULL,
  screen     TEXT NOT NULL,
  prefs      JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_name, screen)
);
