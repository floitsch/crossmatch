CREATE TABLE scores (
  puzzle_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  name TEXT NOT NULL,
  elapsed_ms INTEGER NOT NULL CHECK (elapsed_ms > 0),
  submitted_at INTEGER NOT NULL,
  PRIMARY KEY (puzzle_id, player_id)
);

CREATE INDEX scores_by_time ON scores (puzzle_id, elapsed_ms, submitted_at, player_id);
