CREATE TABLE IF NOT EXISTS entry_metadata (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  filename TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  folder TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
