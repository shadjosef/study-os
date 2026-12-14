PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  token_hash TEXT UNIQUE NOT NULL,
  nickname TEXT COLLATE NOCASE UNIQUE NOT NULL,
  avatar TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  nickname_changed_at INTEGER NOT NULL DEFAULT 0,
  study_minutes INTEGER NOT NULL DEFAULT 0,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  break_count INTEGER NOT NULL DEFAULT 0,
  last_break_at INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  accuracy INTEGER NOT NULL DEFAULT 0,
  secondary_language TEXT NOT NULL DEFAULT '',
  school TEXT NOT NULL DEFAULT '',
  major TEXT NOT NULL DEFAULT '',
  canvas_origin TEXT NOT NULL DEFAULT '',
  newsletter_opt_in INTEGER NOT NULL DEFAULT 0,
  newsletter_opt_in_at INTEGER NOT NULL DEFAULT 0,
  contact_email TEXT NOT NULL DEFAULT '',
  tos_accepted_at INTEGER NOT NULL DEFAULT 0,
  metrics_public INTEGER NOT NULL DEFAULT 1,
  metrics_json TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  sender TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  recipient TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS messages_from ON messages(sender, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_to ON messages(recipient, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  sender TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  is_anon INTEGER NOT NULL DEFAULT 0,
  anon_handle TEXT NOT NULL DEFAULT '',
  anon_color TEXT NOT NULL DEFAULT '',
  reply_to_id TEXT NOT NULL DEFAULT '',
  attachment_id TEXT NOT NULL DEFAULT '',
  deleted_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS chat_latest ON chat_messages(created_at DESC);
CREATE INDEX IF NOT EXISTS chat_sender ON chat_messages(sender, created_at DESC);

CREATE TABLE IF NOT EXISTS presence (
  profile TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  elapsed_seconds INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  break_ends_at INTEGER NOT NULL,
  activity TEXT NOT NULL DEFAULT '',
  in_exercise INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS study_sets (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  cards TEXT NOT NULL,
  card_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS study_sets_recent ON study_sets(created_at DESC);
CREATE INDEX IF NOT EXISTS study_sets_owner ON study_sets(owner);

CREATE TABLE IF NOT EXISTS blocks (
  owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  blocked TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (owner, blocked)
);

CREATE TABLE IF NOT EXISTS study_rooms (
  code TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('group', 'duel')),
  created_at INTEGER NOT NULL,
  starts_at INTEGER NOT NULL DEFAULT 0,
  ends_at INTEGER NOT NULL DEFAULT 0,
  closed_at INTEGER NOT NULL DEFAULT 0,
  deck TEXT
);

CREATE TABLE IF NOT EXISTS room_members (
  code TEXT NOT NULL REFERENCES study_rooms(code) ON DELETE CASCADE,
  profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  ready INTEGER NOT NULL DEFAULT 0,
  finished INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  activity TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (code, profile)
);
CREATE INDEX IF NOT EXISTS rooms_by_member ON room_members(profile);

CREATE TRIGGER IF NOT EXISTS add_room_host AFTER INSERT ON study_rooms
BEGIN
  INSERT INTO room_members(code, profile) VALUES (NEW.code, NEW.owner);
END;

CREATE TABLE IF NOT EXISTS room_answers (
  code TEXT NOT NULL,
  profile TEXT NOT NULL,
  question INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  submitted_value TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (code, profile, question),
  FOREIGN KEY (code, profile) REFERENCES room_members(code, profile) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS duel_ratings (
  profile TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL DEFAULT 1200,
  matches INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS duel_results (
  code TEXT PRIMARY KEY REFERENCES study_rooms(code) ON DELETE CASCADE,
  first_player TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  second_player TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  first_change INTEGER NOT NULL
);

CREATE TRIGGER IF NOT EXISTS apply_duel_result AFTER INSERT ON duel_results
BEGIN
  UPDATE duel_ratings SET matches = matches + 1, rating = rating + NEW.first_change WHERE profile = NEW.first_player;
  UPDATE duel_ratings SET matches = matches + 1, rating = rating - NEW.first_change WHERE profile = NEW.second_player;
END;

CREATE TABLE IF NOT EXISTS duel_invites (
  id TEXT PRIMARY KEY,
  challenger TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  target TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  subject TEXT NOT NULL DEFAULT 'mixed',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'started', 'expired')),
  room_code TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS duel_invites_target ON duel_invites(target, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS duel_invites_challenger ON duel_invites(challenger, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS community_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS archive_passes (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  invite_id TEXT NOT NULL,
  granted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS archive_passes_invite ON archive_passes(invite_id);

CREATE TABLE IF NOT EXISTS invite_codes (
  id TEXT PRIMARY KEY,
  code_hash TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  hint TEXT NOT NULL DEFAULT '',
  max_uses INTEGER NOT NULL DEFAULT 0,
  uses INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS invite_codes_created ON invite_codes(created_at DESC);

CREATE TABLE IF NOT EXISTS profile_sessions (
  token_hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS profile_sessions_owner ON profile_sessions(profile_id, last_used_at DESC);

CREATE TABLE IF NOT EXISTS recovery_keys (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS passkeys (
  credential_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  public_key_spki TEXT NOT NULL,
  algorithm INTEGER NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS passkeys_owner ON passkeys(profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS auth_challenges (
  challenge TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('register', 'login')),
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_challenges_exp ON auth_challenges(expires_at);

CREATE TABLE IF NOT EXISTS device_link_codes (
  code_hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS device_link_codes_owner ON device_link_codes(profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS study_backups (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  session_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS oauth_links (
  provider TEXT NOT NULL,
  provider_sub TEXT NOT NULL,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  email_hint TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, provider_sub)
);
CREATE INDEX IF NOT EXISTS oauth_links_owner ON oauth_links(profile_id);

CREATE TABLE IF NOT EXISTS oauth_pending (
  ticket TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_sub TEXT NOT NULL,
  email_hint TEXT NOT NULL DEFAULT '',
  suggested_name TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_pending_exp ON oauth_pending(expires_at);
CREATE TABLE IF NOT EXISTS community_courses (
  course_key TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  canvas_id TEXT NOT NULL DEFAULT '',
  canvas_origin TEXT NOT NULL DEFAULT 'https://canvas.bi.no',
  school TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  last_seen_at INTEGER NOT NULL,
  topics_json TEXT NOT NULL DEFAULT '[]',
  ed_course_id TEXT NOT NULL DEFAULT '',
  ed_host TEXT NOT NULL DEFAULT '',
  contributor_count INTEGER NOT NULL DEFAULT 1,
  sync_count INTEGER NOT NULL DEFAULT 1,
  verified INTEGER NOT NULL DEFAULT 0,
  official_exam_url TEXT NOT NULL DEFAULT '',
  exam_links_json TEXT NOT NULL DEFAULT '[]',
  syllabus_url TEXT NOT NULL DEFAULT '',
  exam_format_json TEXT NOT NULL DEFAULT '',
  exam_blueprint_json TEXT NOT NULL DEFAULT '',
  first_seen_at INTEGER NOT NULL DEFAULT 0,
  last_changed_at INTEGER NOT NULL DEFAULT 0,
  content_hash TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS community_course_contributors (
  course_key TEXT NOT NULL REFERENCES community_courses(course_key) ON DELETE CASCADE,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  synced_at INTEGER NOT NULL,
  PRIMARY KEY (course_key, profile_id)
);

CREATE TABLE IF NOT EXISTS user_timeedit_feeds (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  ics_text TEXT NOT NULL,
  source_url TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_usage (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  day_utc TEXT NOT NULL,
  used_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, day_utc)
);

CREATE TABLE IF NOT EXISTS user_feedback (
  id TEXT PRIMARY KEY,
  profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  nickname TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'idea',
  message TEXT NOT NULL,
  page_context TEXT NOT NULL DEFAULT '',
  screenshot_data TEXT NOT NULL DEFAULT '',
  meta_json TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS user_feedback_created ON user_feedback(created_at DESC);
CREATE INDEX IF NOT EXISTS user_feedback_owner ON user_feedback(profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_materials (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  course_code TEXT NOT NULL DEFAULT '',
  course_title TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  chunk_count INTEGER NOT NULL,
  complete INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS user_materials_owner ON user_materials(profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_material_chunks (
  material_id TEXT NOT NULL REFERENCES user_materials(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  data_b64 TEXT NOT NULL,
  PRIMARY KEY (material_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS web_daily_visitors (
  day_oslo TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT 'desktop',
  auth_state TEXT NOT NULL DEFAULT 'anon' CHECK (auth_state IN ('anon', 'authed')),
  first_path TEXT NOT NULL DEFAULT '/',
  referrer_host TEXT NOT NULL DEFAULT 'direct',
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  events INTEGER NOT NULL DEFAULT 1,
  has_run INTEGER NOT NULL DEFAULT 0,
  has_attempt INTEGER NOT NULL DEFAULT 0,
  has_auth_open INTEGER NOT NULL DEFAULT 0,
  has_signup INTEGER NOT NULL DEFAULT 0,
  active_sec INTEGER NOT NULL DEFAULT 0,
  has_notes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day_oslo, visitor_hash)
);
CREATE INDEX IF NOT EXISTS web_daily_visitors_day ON web_daily_visitors(day_oslo, auth_state);

CREATE TABLE IF NOT EXISTS web_daily_events (
  day_oslo TEXT NOT NULL,
  event TEXT NOT NULL,
  dim TEXT NOT NULL DEFAULT '',
  auth_state TEXT NOT NULL DEFAULT 'anon' CHECK (auth_state IN ('anon', 'authed')),
  count INTEGER NOT NULL DEFAULT 1,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (day_oslo, event, dim, auth_state)
);
CREATE INDEX IF NOT EXISTS web_daily_events_day ON web_daily_events(day_oslo, event);

CREATE TABLE IF NOT EXISTS encrypted_journals (
  profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  entry_date TEXT NOT NULL,
  payload_enc TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, entry_date)
);
CREATE INDEX IF NOT EXISTS idx_encrypted_journals_profile_updated
  ON encrypted_journals (profile_id, updated_at DESC);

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

CREATE TABLE IF NOT EXISTS pad_sessions (
  code TEXT PRIMARY KEY,
  host_hash TEXT NOT NULL,
  push_hash TEXT NOT NULL,
  profile_id TEXT NOT NULL DEFAULT '',
  active_title TEXT NOT NULL DEFAULT '',
  active_course TEXT NOT NULL DEFAULT '',
  active_state_json TEXT NOT NULL DEFAULT '',
  snap_seq INTEGER NOT NULL DEFAULT 0,
  snap_data TEXT NOT NULL DEFAULT '',
  snap_name TEXT NOT NULL DEFAULT '',
  snap_at INTEGER NOT NULL DEFAULT 0,
  action_seq INTEGER NOT NULL DEFAULT 0,
  action_json TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pad_sessions_expires ON pad_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_pad_sessions_profile ON pad_sessions(profile_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS profiles_rank_idx ON profiles(completed DESC, study_minutes DESC, nickname);
CREATE INDEX IF NOT EXISTS blocks_blocked_owner_idx ON blocks(blocked, owner);
CREATE INDEX IF NOT EXISTS presence_active_idx ON presence(expires_at, mode);
CREATE INDEX IF NOT EXISTS study_rooms_active_idx ON study_rooms(closed_at, starts_at, created_at DESC);
CREATE INDEX IF NOT EXISTS duel_results_first_idx ON duel_results(first_player);
CREATE INDEX IF NOT EXISTS duel_results_second_idx ON duel_results(second_player);
CREATE INDEX IF NOT EXISTS duel_invites_room_idx ON duel_invites(room_code);
CREATE INDEX IF NOT EXISTS duel_ratings_rank_idx ON duel_ratings(rating DESC, matches DESC);
CREATE INDEX IF NOT EXISTS community_courses_dir_idx ON community_courses(status, verified DESC, contributor_count DESC);
CREATE INDEX IF NOT EXISTS community_courses_school_idx ON community_courses(school, status, verified DESC, contributor_count DESC);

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
  source_content_hash TEXT NOT NULL DEFAULT '',
  source_synced_at INTEGER NOT NULL DEFAULT 0,
  covered_topics_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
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

-- Permanent Pre-Exam Spike, Hourly Time-Series, Question Psychometrics & Cohort Retention Warehouse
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

-- 2-Layer Discord-Style Chat, E2EE Anonymous DMs, File Sharing & Real-Account Moderation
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
