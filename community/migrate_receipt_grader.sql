-- Copyright-safe one-way SHA-256 MCQ answer-key cache for Post-Exam WISEflow Receipt Grader.
-- Stores ONLY one-way hashes of normalized stems/options + Study-OS rationales (zero verbatim exam text).
CREATE TABLE IF NOT EXISTS mcq_grade_keys (
  question_hash TEXT PRIMARY KEY,
  course_code TEXT NOT NULL DEFAULT '',
  correct_option_hashes TEXT NOT NULL DEFAULT '[]',
  confidence TEXT NOT NULL DEFAULT 'high',
  rationale TEXT NOT NULL DEFAULT '',
  topic_hint TEXT NOT NULL DEFAULT '',
  model_label TEXT NOT NULL DEFAULT '',
  verified_by_admin INTEGER NOT NULL DEFAULT 0,
  flag_count INTEGER NOT NULL DEFAULT 0,
  hits INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mcq_grade_keys_course ON mcq_grade_keys(course_code, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_mcq_grade_keys_review ON mcq_grade_keys(verified_by_admin, flag_count DESC, updated_at DESC);
