ALTER TABLE accounts ADD COLUMN created_at INTEGER;
--> statement-breakpoint
CREATE TABLE account_signup_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX account_signup_tokens_email ON account_signup_tokens(email);
--> statement-breakpoint
CREATE INDEX account_signup_tokens_expiry ON account_signup_tokens(expires_at);
