-- Collective post-exam memory reconstruction table (anonymous or signed-in student submissions).
-- Safe to run once against existing study-os-community D1 database.

CREATE TABLE IF NOT EXISTS exam_recall_entries (
  id TEXT PRIMARY KEY,
  exam_key TEXT NOT NULL,
  slot TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Anonymous',
  profile_id TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL,
  ip_hash TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS exam_recall_exam_slot ON exam_recall_entries(exam_key, status, created_at DESC);
CREATE INDEX IF NOT EXISTS exam_recall_ip_rate ON exam_recall_entries(ip_hash, created_at DESC);
