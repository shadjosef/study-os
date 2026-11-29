-- Live study activity label on presence + public-by-default (opt-out) study metrics snapshot on profiles
ALTER TABLE presence ADD COLUMN activity TEXT NOT NULL DEFAULT '';
ALTER TABLE profiles ADD COLUMN metrics_public INTEGER NOT NULL DEFAULT 1;
ALTER TABLE profiles ADD COLUMN metrics_json TEXT NOT NULL DEFAULT '';
