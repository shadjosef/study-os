CREATE TABLE IF NOT EXISTS exam_briefings (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL DEFAULT 'econ-2522',
  exam_code TEXT NOT NULL DEFAULT 'EXC 3420',
  title TEXT NOT NULL,
  briefing_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  dismissed_at INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_exam_briefings_owner
  ON exam_briefings(profile_id, dismissed_at, created_at DESC);
