ALTER TABLE match_results ADD COLUMN variant TEXT NOT NULL DEFAULT 'x' CHECK (variant IN ('x', 'classic', 'fives'));
