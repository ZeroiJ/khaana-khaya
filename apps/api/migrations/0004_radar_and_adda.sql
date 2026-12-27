CREATE TABLE IF NOT EXISTS adda_episodes (
  id TEXT PRIMARY KEY,
  target_lang TEXT NOT NULL,
  title TEXT NOT NULL,
  segments_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS adda_segments (
  episode_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  text_native TEXT NOT NULL,
  audio_mp3 BLOB,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (episode_id, idx)
);
