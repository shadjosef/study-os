-- 2-Layer Discord-Style Chat (Normal + Anonymous), E2EE Anonymous DMs, File Sharing & Real-Account Moderation
-- Additive & idempotent for existing D1 databases.
-- Note: SQLite ALTER TABLE ADD COLUMN errors if column already exists; run safely on fresh or existing DBs.

CREATE TABLE IF NOT EXISTS user_e2ee_keys (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  pub_jwk TEXT NOT NULL,
  fingerprint TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS anon_dm_threads (
  id TEXT PRIMARY KEY,
  pair_key TEXT UNIQUE NOT NULL,
  user_a TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_b TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  alias_a TEXT NOT NULL,
  alias_b TEXT NOT NULL,
  color_a TEXT NOT NULL DEFAULT '#0f766e',
  color_b TEXT NOT NULL DEFAULT '#4f46e5',
  reveal_a INTEGER NOT NULL DEFAULT 0,
  reveal_b INTEGER NOT NULL DEFAULT 0,
  source_msg_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_anon_dm_threads_a ON anon_dm_threads(user_a, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_anon_dm_threads_b ON anon_dm_threads(user_b, updated_at DESC);

CREATE TABLE IF NOT EXISTS anon_dm_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES anon_dm_threads(id) ON DELETE CASCADE,
  sender TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  is_encrypted INTEGER NOT NULL DEFAULT 1,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL DEFAULT '',
  sender_pub_jwk TEXT NOT NULL DEFAULT '',
  reply_to_id TEXT NOT NULL DEFAULT '',
  attachment_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_anon_dm_messages_thread ON anon_dm_messages(thread_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_attachments (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (scope IN ('global', 'anon_dm', 'dm')),
  thread_id TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  is_encrypted INTEGER NOT NULL DEFAULT 0,
  iv TEXT NOT NULL DEFAULT '',
  data_b64 TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_attachments_expires ON chat_attachments(expires_at);
CREATE INDEX IF NOT EXISTS idx_chat_attachments_thread ON chat_attachments(thread_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_moderation (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  muted_until INTEGER NOT NULL DEFAULT 0,
  banned INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  moderated_by TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chat_reports (
  id TEXT PRIMARY KEY,
  reporter TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  target_profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  scope TEXT NOT NULL DEFAULT 'global',
  message_id TEXT NOT NULL DEFAULT '',
  thread_id TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_reports_status ON chat_reports(status, created_at DESC);

ALTER TABLE chat_messages ADD COLUMN is_anon INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chat_messages ADD COLUMN anon_handle TEXT NOT NULL DEFAULT '';
ALTER TABLE chat_messages ADD COLUMN anon_color TEXT NOT NULL DEFAULT '';
ALTER TABLE chat_messages ADD COLUMN reply_to_id TEXT NOT NULL DEFAULT '';
ALTER TABLE chat_messages ADD COLUMN attachment_id TEXT NOT NULL DEFAULT '';
ALTER TABLE chat_messages ADD COLUMN deleted_at INTEGER NOT NULL DEFAULT 0;
