CREATE TABLE IF NOT EXISTS pad_sessions (
  code TEXT PRIMARY KEY,
  host_hash TEXT NOT NULL,
  push_hash TEXT NOT NULL,
  active_title TEXT NOT NULL DEFAULT '',
  active_course TEXT NOT NULL DEFAULT '',
  snap_seq INTEGER NOT NULL DEFAULT 0,
  snap_data TEXT NOT NULL DEFAULT '',
  snap_name TEXT NOT NULL DEFAULT '',
  snap_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pad_sessions_expires ON pad_sessions(expires_at);
