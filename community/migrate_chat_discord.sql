-- Discord-Style Chat Reactions (Global #Community, Normal DMs & Anonymous E2EE DMs)
CREATE TABLE IF NOT EXISTS chat_reactions (
  scope TEXT NOT NULL CHECK (scope IN ('global', 'dm', 'anon_dm')),
  message_id TEXT NOT NULL,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (scope, message_id, profile_id, emoji)
);
CREATE INDEX IF NOT EXISTS idx_chat_reactions_scope_time ON chat_reactions(scope, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_reactions_msg ON chat_reactions(scope, message_id);
