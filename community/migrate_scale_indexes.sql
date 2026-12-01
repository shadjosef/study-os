-- Scale indexes for 100-1,000+ active students on EU D1
CREATE INDEX IF NOT EXISTS profiles_rank_idx ON profiles(completed DESC, study_minutes DESC, nickname);
CREATE INDEX IF NOT EXISTS blocks_blocked_owner_idx ON blocks(blocked, owner);
CREATE INDEX IF NOT EXISTS presence_active_idx ON presence(expires_at, mode);
CREATE INDEX IF NOT EXISTS study_rooms_active_idx ON study_rooms(closed_at, starts_at, created_at DESC);
CREATE INDEX IF NOT EXISTS duel_results_first_idx ON duel_results(first_player);
CREATE INDEX IF NOT EXISTS duel_results_second_idx ON duel_results(second_player);
CREATE INDEX IF NOT EXISTS duel_invites_room_idx ON duel_invites(room_code);
CREATE INDEX IF NOT EXISTS duel_ratings_rank_idx ON duel_ratings(rating DESC, matches DESC);
CREATE INDEX IF NOT EXISTS community_courses_dir_idx ON community_courses(status, verified DESC, contributor_count DESC);
