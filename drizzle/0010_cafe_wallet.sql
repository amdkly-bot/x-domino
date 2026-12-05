CREATE TABLE cafe_ledger (
  owner TEXT NOT NULL,
  receipt TEXT NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY (owner, receipt)
);
--> statement-breakpoint
CREATE TABLE cafe_style (
  owner TEXT PRIMARY KEY,
  theme TEXT NOT NULL DEFAULT 'cafe',
  skin TEXT NOT NULL DEFAULT 'ivory'
);
