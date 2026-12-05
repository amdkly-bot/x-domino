CREATE TABLE room_moves (
  room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  move_id TEXT NOT NULL,
  PRIMARY KEY (room_code, move_id)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX club_presence_last_seen ON club_presence(seen_at);
--> statement-breakpoint
CREATE INDEX club_presence_room ON club_presence(room_code) WHERE room_code IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER clear_deleted_room_presence AFTER DELETE ON rooms
BEGIN
  UPDATE club_presence SET room_code = NULL, playing = 0 WHERE room_code = OLD.code;
END;
--> statement-breakpoint
CREATE INDEX rooms_legacy_expiry ON rooms(expires_at)
WHERE json_extract(payload, '$.expiryVersion') IS NULL AND
  (json_extract(payload, '$.status') = 'LOBBY' OR json_extract(payload, '$.engine.matchOver') = 1);
