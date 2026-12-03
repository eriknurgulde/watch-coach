CREATE TABLE IF NOT EXISTS samples (
  code TEXT NOT NULL,
  s INTEGER NOT NULL,          -- start, wall minutes since epoch (Date.UTC(...)/60000)
  e INTEGER NOT NULL,          -- end, same scale
  v TEXT NOT NULL,             -- value (number as text, sleep kind, workout name)
  src TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL, -- ms since epoch, server time of last change
  PRIMARY KEY (code, s, e, src)
);
CREATE INDEX IF NOT EXISTS idx_samples_updated ON samples(updated_at);
CREATE INDEX IF NOT EXISTS idx_samples_s ON samples(s);
CREATE TABLE IF NOT EXISTS ingests (
  at INTEGER NOT NULL,
  lines INTEGER NOT NULL,
  upserted INTEGER NOT NULL,
  bad INTEGER NOT NULL,
  client TEXT
);
CREATE INDEX IF NOT EXISTS idx_ingests_at ON ingests(at);
-- v2 cloud docs (also in migrations/0002_v2.sql)
CREATE TABLE IF NOT EXISTS journal (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,          -- JSON object
  cts INTEGER NOT NULL,        -- client modified time (ms) - last-writer-wins key
  deleted INTEGER NOT NULL DEFAULT 0, -- tombstone
  updated_at INTEGER NOT NULL  -- server ms of last change (pull cursor)
);
CREATE INDEX IF NOT EXISTS idx_journal_updated ON journal(updated_at);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,          -- JSON object
  cts INTEGER NOT NULL,        -- client modified time (ms) - last-writer-wins key
  deleted INTEGER NOT NULL DEFAULT 0, -- tombstone
  updated_at INTEGER NOT NULL  -- server ms of last change (pull cursor)
);
CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at);
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,          -- JSON object
  cts INTEGER NOT NULL,        -- client modified time (ms) - last-writer-wins key
  deleted INTEGER NOT NULL DEFAULT 0, -- tombstone
  updated_at INTEGER NOT NULL  -- server ms of last change (pull cursor)
);
CREATE INDEX IF NOT EXISTS idx_plans_updated ON plans(updated_at);
CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,             -- JSON
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  sub TEXT NOT NULL,           -- PushSubscription JSON {endpoint, keys:{p256dh, auth}}
  prefs TEXT NOT NULL,         -- JSON {morning, bedtime, nudge, weekly}
  created_at INTEGER NOT NULL,
  last_ok INTEGER,
  fails INTEGER NOT NULL DEFAULT 0
);
