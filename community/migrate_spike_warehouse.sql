-- Permanent Pre-Exam Spike, Hourly Time-Series, Question Psychometrics & Cohort Retention Warehouse
-- Additive & idempotent: safe to run multiple times on existing D1 databases.
-- Privacy: raw daily/hourly visitor hashes still expire (90d / 30d), while strictly anonymous
-- aggregate rollups (web_daily_archive, web_hourly_metrics, web_hourly_courses,
-- question_telemetry_agg, web_daily_events) and authenticated daily activity ledgers
-- (profile_daily_activity) are retained permanently for year-over-year exam analytics.

CREATE TABLE IF NOT EXISTS web_daily_archive (
  day_oslo TEXT PRIMARY KEY,
  anon INTEGER NOT NULL DEFAULT 0,
  authed INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  started_run INTEGER NOT NULL DEFAULT 0,
  attempted INTEGER NOT NULL DEFAULT 0,
  opened_auth INTEGER NOT NULL DEFAULT 0,
  signed_up INTEGER NOT NULL DEFAULT 0,
  read_notes INTEGER NOT NULL DEFAULT 0,
  active_sec INTEGER NOT NULL DEFAULT 0,
  total_events INTEGER NOT NULL DEFAULT 0,
  desktop_visitors INTEGER NOT NULL DEFAULT 0,
  mobile_visitors INTEGER NOT NULL DEFAULT 0,
  tablet_visitors INTEGER NOT NULL DEFAULT 0,
  peak_concurrent INTEGER NOT NULL DEFAULT 0,
  peak_working INTEGER NOT NULL DEFAULT 0,
  ai_prompts INTEGER NOT NULL DEFAULT 0,
  new_profiles INTEGER NOT NULL DEFAULT 0,
  dau_authed INTEGER NOT NULL DEFAULT 0,
  top_courses_json TEXT NOT NULL DEFAULT '[]',
  top_referrers_json TEXT NOT NULL DEFAULT '[]',
  countries_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS web_hourly_metrics (
  day_oslo TEXT NOT NULL,
  hour_oslo INTEGER NOT NULL,
  unique_visitors INTEGER NOT NULL DEFAULT 0,
  anon_visitors INTEGER NOT NULL DEFAULT 0,
  authed_visitors INTEGER NOT NULL DEFAULT 0,
  requests INTEGER NOT NULL DEFAULT 0,
  page_views INTEGER NOT NULL DEFAULT 0,
  runs_started INTEGER NOT NULL DEFAULT 0,
  runs_completed INTEGER NOT NULL DEFAULT 0,
  questions_attempted INTEGER NOT NULL DEFAULT 0,
  questions_pass INTEGER NOT NULL DEFAULT 0,
  questions_miss INTEGER NOT NULL DEFAULT 0,
  hints_opened INTEGER NOT NULL DEFAULT 0,
  solution_reveals INTEGER NOT NULL DEFAULT 0,
  notes_opens INTEGER NOT NULL DEFAULT 0,
  signups INTEGER NOT NULL DEFAULT 0,
  auth_opens INTEGER NOT NULL DEFAULT 0,
  active_sec INTEGER NOT NULL DEFAULT 0,
  ai_prompts INTEGER NOT NULL DEFAULT 0,
  pad_events INTEGER NOT NULL DEFAULT 0,
  client_errors INTEGER NOT NULL DEFAULT 0,
  desktop_events INTEGER NOT NULL DEFAULT 0,
  mobile_events INTEGER NOT NULL DEFAULT 0,
  tablet_events INTEGER NOT NULL DEFAULT 0,
  peak_concurrent INTEGER NOT NULL DEFAULT 0,
  peak_working INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day_oslo, hour_oslo)
);
CREATE INDEX IF NOT EXISTS idx_web_hourly_metrics_day
  ON web_hourly_metrics(day_oslo DESC, hour_oslo DESC);

CREATE TABLE IF NOT EXISTS web_hourly_visitors (
  day_oslo TEXT NOT NULL,
  hour_oslo INTEGER NOT NULL,
  visitor_hash TEXT NOT NULL,
  auth_state TEXT NOT NULL DEFAULT 'anon' CHECK (auth_state IN ('anon', 'authed')),
  first_seen_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day_oslo, hour_oslo, visitor_hash)
);
CREATE INDEX IF NOT EXISTS idx_web_hourly_visitors_day
  ON web_hourly_visitors(day_oslo, hour_oslo);

CREATE TABLE IF NOT EXISTS web_hourly_courses (
  day_oslo TEXT NOT NULL,
  hour_oslo INTEGER NOT NULL,
  course_id TEXT NOT NULL,
  runs_started INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  pass_count INTEGER NOT NULL DEFAULT 0,
  miss_count INTEGER NOT NULL DEFAULT 0,
  notes_opens INTEGER NOT NULL DEFAULT 0,
  active_sec INTEGER NOT NULL DEFAULT 0,
  ai_prompts INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day_oslo, hour_oslo, course_id)
);
CREATE INDEX IF NOT EXISTS idx_web_hourly_courses_day
  ON web_hourly_courses(day_oslo DESC, hour_oslo DESC);

CREATE TABLE IF NOT EXISTS question_telemetry_agg (
  course_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  pass_count INTEGER NOT NULL DEFAULT 0,
  miss_count INTEGER NOT NULL DEFAULT 0,
  hints INTEGER NOT NULL DEFAULT 0,
  reveals INTEGER NOT NULL DEFAULT 0,
  total_active_sec INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (course_id, question_id)
);
CREATE INDEX IF NOT EXISTS idx_question_telemetry_course
  ON question_telemetry_agg(course_id, attempts DESC);

CREATE TABLE IF NOT EXISTS profile_daily_activity (
  day_oslo TEXT NOT NULL,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  first_seen_at INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER NOT NULL DEFAULT 0,
  presence_pings INTEGER NOT NULL DEFAULT 0,
  sync_count INTEGER NOT NULL DEFAULT 0,
  ai_prompts INTEGER NOT NULL DEFAULT 0,
  study_minutes_snapshot INTEGER NOT NULL DEFAULT 0,
  completed_snapshot INTEGER NOT NULL DEFAULT 0,
  attempts_snapshot INTEGER NOT NULL DEFAULT 0,
  accuracy_snapshot INTEGER NOT NULL DEFAULT 0,
  surfaces_csv TEXT NOT NULL DEFAULT '',
  last_course TEXT NOT NULL DEFAULT '',
  last_activity TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (day_oslo, profile_id)
);
CREATE INDEX IF NOT EXISTS idx_profile_daily_activity_profile
  ON profile_daily_activity(profile_id, day_oslo DESC);
CREATE INDEX IF NOT EXISTS idx_profile_daily_activity_day
  ON profile_daily_activity(day_oslo DESC);
