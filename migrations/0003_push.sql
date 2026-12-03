-- v3: settings for server-side scores, push subscriptions, "already sent" markers. Safe to re-run.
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
