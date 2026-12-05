CREATE TABLE account_recovery_addresses (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  verified_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE account_recovery_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('verify', 'reset')),
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX account_recovery_one_verification ON account_recovery_tokens(account_id) WHERE kind = 'verify';
--> statement-breakpoint
CREATE INDEX account_recovery_tokens_account ON account_recovery_tokens(account_id);
--> statement-breakpoint
CREATE INDEX account_recovery_tokens_expiry ON account_recovery_tokens(expires_at);
