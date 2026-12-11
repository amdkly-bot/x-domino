CREATE INDEX IF NOT EXISTS game_invites_recipient_expiry ON game_invites(recipient_id, expires_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS game_invites_room ON game_invites(room_code);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS game_invites_sender ON game_invites(sender_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS account_sessions_account ON account_sessions(account_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS match_results_variant_finished ON match_results(variant, finished_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS match_results_account_finished ON match_results(account_id, finished_at DESC);
