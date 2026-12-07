-- Study-OS Course Source Lineage, Sync Changelog & Sheet Freshness Migration
-- Safe, idempotent D1 migration: stores ONLY copyright-safe structural metadata
-- (zero file bytes, zero student PII) so Study-OS can backtrack exactly when new
-- files/topics/exam links entered the platform and diff them against Reference
-- Sheets and Exam Priority banks.

ALTER TABLE community_courses ADD COLUMN first_seen_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE community_courses ADD COLUMN last_changed_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE community_courses ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';

ALTER TABLE community_reference_sheets ADD COLUMN source_content_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE community_reference_sheets ADD COLUMN source_synced_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE community_reference_sheets ADD COLUMN covered_topics_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE community_reference_sheets ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS course_artifacts (
  course_key TEXT NOT NULL,
  artifact_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('topic', 'file', 'exam_link', 'announcement', 'locked_item', 'syllabus', 'blueprint', 'other')),
  title TEXT NOT NULL,
  external_id TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'canvas',
  published_at INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  unlocked_at INTEGER NOT NULL DEFAULT 0,
  is_locked INTEGER NOT NULL DEFAULT 0,
  is_exam_relevant INTEGER NOT NULL DEFAULT 0,
  content_fingerprint TEXT NOT NULL DEFAULT '',
  covered_in_sheet_at INTEGER NOT NULL DEFAULT 0,
  covered_in_bank_at INTEGER NOT NULL DEFAULT 0,
  meta_json TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (course_key, artifact_key)
);
CREATE INDEX IF NOT EXISTS idx_course_artifacts_first_seen
  ON course_artifacts(course_key, first_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_course_artifacts_uncovered
  ON course_artifacts(course_key, is_exam_relevant, covered_in_sheet_at, covered_in_bank_at);
CREATE INDEX IF NOT EXISTS idx_course_artifacts_global_new
  ON course_artifacts(first_seen_at DESC);

CREATE TABLE IF NOT EXISTS course_sync_events (
  id TEXT PRIMARY KEY,
  course_key TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'canvas',
  event_kind TEXT NOT NULL DEFAULT 'sync_delta' CHECK (event_kind IN ('course_created', 'sync_delta', 'sheet_published', 'bank_audited')),
  added_topics_count INTEGER NOT NULL DEFAULT 0,
  added_files_count INTEGER NOT NULL DEFAULT 0,
  added_links_count INTEGER NOT NULL DEFAULT 0,
  unlocked_count INTEGER NOT NULL DEFAULT 0,
  delta_pct REAL NOT NULL DEFAULT 0,
  summary TEXT NOT NULL DEFAULT '',
  diff_json TEXT NOT NULL DEFAULT '{}',
  prev_hash TEXT NOT NULL DEFAULT '',
  next_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_course_sync_events_course
  ON course_sync_events(course_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_course_sync_events_recent
  ON course_sync_events(created_at DESC);
