CREATE INDEX rooms_public_recent ON rooms(expires_at DESC)
WHERE json_extract(payload, '$.visibility') = 'public';
--> statement-breakpoint
CREATE TABLE match_details (
  account_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('online', 'solo')),
  ranked INTEGER NOT NULL CHECK(ranked IN (0, 1)),
  score INTEGER NOT NULL,
  target_limit INTEGER NOT NULL CHECK(target_limit IN (101, 151)),
  PRIMARY KEY(account_id, match_id),
  FOREIGN KEY(account_id, match_id) REFERENCES match_results(account_id, match_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE club_presence (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  seen_at INTEGER NOT NULL,
  playing INTEGER NOT NULL CHECK(playing IN (0, 1))
);
--> statement-breakpoint
CREATE TABLE game_invites (
  recipient_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY(recipient_id, room_code)
);
