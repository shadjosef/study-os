-- Deduplicated Community Reference Sheets & Opt-In Original Synthetic Study Set Queue
CREATE TABLE IF NOT EXISTS community_reference_sheets (
  course_key TEXT PRIMARY KEY,
  school TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  markdown TEXT NOT NULL DEFAULT '',
  topics_json TEXT NOT NULL DEFAULT '[]',
  topic_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'generating' CHECK (status IN ('generating', 'ready', 'verified', 'failed')),
  model_label TEXT NOT NULL DEFAULT '',
  source_attestation TEXT NOT NULL DEFAULT 'syllabus_outline',
  requested_by TEXT NOT NULL DEFAULT '',
  request_count INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ref_sheets_status_updated
  ON community_reference_sheets(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS community_contributions (
  id TEXT PRIMARY KEY,
  course_key TEXT NOT NULL,
  school TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL DEFAULT '',
  course_title TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'study_set' CHECK (kind IN ('study_set', 'syllabus_outline')),
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  attestation_checked INTEGER NOT NULL DEFAULT 0,
  input_hash TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  synthesized_json TEXT NOT NULL DEFAULT '',
  quality_score INTEGER NOT NULL DEFAULT 0,
  quality_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'synthesized', 'approved', 'rejected')),
  submitted_by TEXT NOT NULL DEFAULT '',
  submitter_name TEXT NOT NULL DEFAULT '',
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contrib_dedup
  ON community_contributions(course_key, input_hash);
CREATE INDEX IF NOT EXISTS idx_contrib_status_created
  ON community_contributions(status, created_at DESC);
