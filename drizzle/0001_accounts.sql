CREATE TABLE accounts (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  nickname TEXT NOT NULL,
  avatar TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE account_sessions (
  secret_hash TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX account_sessions_expiry ON account_sessions(expires_at);
--> statement-breakpoint
CREATE TABLE account_attempts (
  bucket TEXT PRIMARY KEY NOT NULL,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX account_attempts_expiry ON account_attempts(window_start);
--> statement-breakpoint
CREATE TABLE match_results (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL,
  place INTEGER NOT NULL,
  level_points INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, match_id)
);
