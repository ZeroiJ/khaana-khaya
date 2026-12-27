CREATE TABLE IF NOT EXISTS circles (
  id TEXT PRIMARY KEY,
  owner_name TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS spark_groups (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  group_type TEXT NOT NULL,
  name TEXT NOT NULL,
  join_token TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  preferred_language TEXT NOT NULL,
  joined_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_members_circle
  ON members (circle_id, created_at ASC);

ALTER TABLE adda_episodes ADD COLUMN circle_id TEXT NOT NULL DEFAULT 'default';
ALTER TABLE adda_episodes ADD COLUMN group_id TEXT;
ALTER TABLE voice_drops ADD COLUMN group_id TEXT;

CREATE INDEX IF NOT EXISTS idx_voice_drops_group_created
  ON voice_drops (group_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_adda_episodes_circle_created
  ON adda_episodes (circle_id, created_at DESC);
