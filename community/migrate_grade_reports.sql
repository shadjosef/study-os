-- Anonymous, cryptographically unlinkable exam grade & course rating reports
-- Zero PII stored: dedupe_hash = HMAC-SHA256(pepper, subjectKey:inst:courseCode:term)
CREATE TABLE IF NOT EXISTS course_grade_reports (
  dedupe_hash TEXT PRIMARY KEY,
  inst TEXT NOT NULL,
  course_code TEXT NOT NULL,
  term TEXT NOT NULL,
  grade TEXT NOT NULL CHECK (grade IN ('A','B','C','D','E','F','PASS','FAIL')),
  score_pct REAL,
  difficulty INTEGER CHECK (difficulty IS NULL OR (difficulty >= 1 AND difficulty <= 5)),
  workload INTEGER CHECK (workload IS NULL OR (workload >= 1 AND workload <= 5)),
  relevance INTEGER CHECK (relevance IS NULL OR (relevance >= 1 AND relevance <= 5)),
  studyos_bucket INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_grade_reports_course
  ON course_grade_reports(inst, course_code, term);
CREATE INDEX IF NOT EXISTS idx_grade_reports_updated
  ON course_grade_reports(updated_at DESC);
