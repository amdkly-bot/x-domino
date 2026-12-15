CREATE TABLE board_rooms (
  code TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  payload TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX board_room_expiry ON board_rooms(expires_at);
