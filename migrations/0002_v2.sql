-- v2: cloud docs (journal, sessions, plans). Safe to re-run.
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
