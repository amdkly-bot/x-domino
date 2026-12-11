CREATE TABLE action_rate_limits (
  bucket TEXT NOT NULL,
  window_end INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  PRIMARY KEY(bucket, window_end)
);
--> statement-breakpoint
CREATE INDEX action_rate_limits_expiry ON action_rate_limits(window_end);
