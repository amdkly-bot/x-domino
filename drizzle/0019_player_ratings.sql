CREATE TABLE player_ratings (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  variant TEXT NOT NULL CHECK (variant IN ('x', 'classic', 'fives')),
  rating INTEGER NOT NULL DEFAULT 1000,
  peak_rating INTEGER NOT NULL DEFAULT 1000,
  ranked_games INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, variant)
);
--> statement-breakpoint
CREATE INDEX player_ratings_variant_rating ON player_ratings(variant, rating DESC);
--> statement-breakpoint
CREATE TABLE login_streaks (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  current_day INTEGER NOT NULL DEFAULT 0,
  last_day_key TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
