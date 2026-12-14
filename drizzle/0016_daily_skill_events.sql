CREATE TABLE daily_skill_events (
  account_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  skill TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  PRIMARY KEY (account_id, day_key, skill, ref_id)
);
