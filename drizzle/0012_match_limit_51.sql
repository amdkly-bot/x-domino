CREATE TABLE match_details_with_fives_limit (
  account_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('online', 'solo')),
  ranked INTEGER NOT NULL CHECK(ranked IN (0, 1)),
  score INTEGER NOT NULL,
  target_limit INTEGER NOT NULL CHECK(target_limit IN (51, 101, 151)),
  PRIMARY KEY(account_id, match_id),
  FOREIGN KEY(account_id, match_id) REFERENCES match_results(account_id, match_id) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO match_details_with_fives_limit(account_id, match_id, mode, ranked, score, target_limit)
SELECT account_id, match_id, mode, ranked, score, target_limit FROM match_details;
--> statement-breakpoint
DROP TABLE match_details;
--> statement-breakpoint
ALTER TABLE match_details_with_fives_limit RENAME TO match_details;
