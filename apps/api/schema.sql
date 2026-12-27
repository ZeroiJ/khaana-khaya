-- Khaana Khaya? Core D1 Schema (Day 1 - Day 4)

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

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  name TEXT NOT NULL,
  relation TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  preferred_language TEXT NOT NULL,
  last_called_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_members_circle
  ON members (circle_id, created_at ASC);

CREATE TABLE IF NOT EXISTS voice_drops (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  about_member_id TEXT NOT NULL,
  raw_transcript TEXT NOT NULL,
  clean_text TEXT NOT NULL,
  source_lang TEXT NOT NULL,
  english_canonical_text TEXT NOT NULL,
  kind TEXT NOT NULL,
  group_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_voice_drops_member_created
  ON voice_drops (about_member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_voice_drops_group_created
  ON voice_drops (group_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sparks (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  token TEXT UNIQUE NOT NULL,
  question_native TEXT NOT NULL,
  question_english TEXT NOT NULL,
  question_audio BLOB,
  status TEXT NOT NULL,
  reply_drop_id TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS whispers (
  member_id TEXT PRIMARY KEY,
  whisper_text TEXT NOT NULL,
  audio_mp3 BLOB,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS care_states (
  member_id TEXT PRIMARY KEY,
  quoted_health_raw TEXT,
  quoted_health_english TEXT,
  pending_promises_json TEXT NOT NULL,
  emotional_tone REAL,
  urgency_choice TEXT,
  call_now_prob REAL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS call_sessions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);

CREATE TABLE IF NOT EXISTS adda_episodes (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL DEFAULT 'default',
  group_id TEXT,
  target_lang TEXT NOT NULL,
  title TEXT NOT NULL,
  segments_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_adda_episodes_circle_created
  ON adda_episodes (circle_id, created_at DESC);

CREATE TABLE IF NOT EXISTS adda_segments (
  episode_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  text_native TEXT NOT NULL,
  audio_mp3 BLOB,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (episode_id, idx)
);
