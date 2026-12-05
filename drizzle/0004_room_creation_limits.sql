CREATE TABLE room_creation_limits (
  bucket TEXT NOT NULL,
  window_end INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  PRIMARY KEY(bucket, window_end)
);
--> statement-breakpoint
CREATE INDEX room_creation_limits_expiry ON room_creation_limits(window_end);
