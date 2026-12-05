CREATE TABLE friend_requests (
  sender_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(sender_id, recipient_id),
  CHECK(sender_id <> recipient_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX friend_requests_pair ON friend_requests(min(sender_id, recipient_id), max(sender_id, recipient_id));
--> statement-breakpoint
CREATE INDEX friend_requests_recipient ON friend_requests(recipient_id);
