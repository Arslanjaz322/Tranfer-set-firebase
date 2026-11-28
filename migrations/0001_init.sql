-- Transfer Set: Cloudflare D1 (SQLite) schema.
-- Apply with:  npx wrangler d1 migrations apply transfer-set-db --remote
-- All timestamps are ISO-8601 UTC text (e.g. 2026-11-28T10:15:30.123Z) so they sort correctly as text.

-- ===== users (created on first Google sign-in) =====
CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  google_sub      TEXT UNIQUE,
  email           TEXT NOT NULL,
  full_name       TEXT,
  avatar_url      TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_sign_in_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users (lower(email));

-- ===== login sessions (only a SHA-256 hash of the cookie token is stored) =====
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,            -- unix milliseconds
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

-- ===== saved files (fill-in details only; max 10 per user, enforced in code) =====
CREATE TABLE IF NOT EXISTS documents (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  data         TEXT NOT NULL DEFAULT '{}',   -- JSON text
  filled_count INTEGER NOT NULL DEFAULT 0,
  page_count   INTEGER NOT NULL DEFAULT 0,   -- deprecated, always 0
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS documents_user_updated_idx ON documents (user_id, updated_at DESC);

-- ===== activity history (written by the server on every file change) =====
CREATE TABLE IF NOT EXISTS activity_log (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  document_id   TEXT,
  document_name TEXT NOT NULL,
  action        TEXT NOT NULL CHECK (action IN ('created', 'saved', 'renamed', 'deleted')),
  details       TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS activity_log_user_created_idx ON activity_log (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS activity_log_created_idx ON activity_log (created_at DESC);

-- ===== owner panel: failed/successful login attempts (rate limiting) =====
CREATE TABLE IF NOT EXISTS admin_login_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ip         TEXT NOT NULL,
  success    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS admin_login_attempts_ip_idx ON admin_login_attempts (ip, created_at DESC);

-- ===== shared templates (the tool's pages + categories) =====
-- D1 limits a row to 2 MB, so the (possibly large) JSON text is stored in chunks.
CREATE TABLE IF NOT EXISTS site_config (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  rev        INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT OR IGNORE INTO site_config (id, rev) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS site_config_chunks (
  kind  TEXT NOT NULL CHECK (kind IN ('pages', 'cats')),
  part  INTEGER NOT NULL,
  chunk TEXT NOT NULL,
  PRIMARY KEY (kind, part)
);

-- ===== editable home page content =====
CREATE TABLE IF NOT EXISTS home_content (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  content    TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ===== website logo (set from /admin -> Logo) =====
CREATE TABLE IF NOT EXISTS site_branding (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  logo_data  TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
