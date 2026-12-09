-- ═══════════════════════════════════════════════════════════════════════════════
-- NEXUS CONVERTER — Database Schema (SQLite)
-- ═══════════════════════════════════════════════════════════════════════════════

-- ─── Users ───────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  email           TEXT UNIQUE NOT NULL,
  password_hash   TEXT,                 -- NULL for social-only accounts
  provider        TEXT DEFAULT 'email', -- email | google | github
  provider_id     TEXT,                 -- social provider ID
  role            TEXT DEFAULT 'free',  -- free | premium | admin
  is_active       INTEGER DEFAULT 1,
  daily_count     INTEGER DEFAULT 0,    -- downloads/conversions today
  daily_reset_at  TEXT NOT NULL,        -- ISO date of last reset
  subscription    TEXT DEFAULT 'none',  -- none | monthly | yearly
  sub_expires_at  TEXT,                 -- ISO date of subscription expiry
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- ─── Downloads / Conversion history ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS downloads (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  url          TEXT,
  format       TEXT NOT NULL,
  quality      TEXT NOT NULL,
  file_name    TEXT,
  file_size    INTEGER,
  status       TEXT NOT NULL,          -- queued | processing | completed | failed
  created_at   TEXT NOT NULL,
  completed_at TEXT,

  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_downloads_user_id ON downloads(user_id);
CREATE INDEX IF NOT EXISTS idx_downloads_created_at ON downloads(created_at);

-- ─── Admin emails (super-admins with total access) ───────────────────────────

CREATE TABLE IF NOT EXISTS admin_emails (
  email  TEXT PRIMARY KEY,
  added_at TEXT NOT NULL
);

INSERT OR IGNORE INTO admin_emails (email, added_at) VALUES
  ('azmi.hitech@gmail.com', datetime('now')),
  ('azmi@hitech.tn',        datetime('now'));
