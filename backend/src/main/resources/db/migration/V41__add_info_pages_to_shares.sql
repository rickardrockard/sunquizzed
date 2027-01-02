-- Info pages in shared quizzes (ADR 0039). The shares from before have none, and no run of them is
-- on one, so that the runs in progress go on.
ALTER TABLE share ADD COLUMN pages jsonb NOT NULL DEFAULT '[]';
-- On a page: its number among those after the latest question. Otherwise 0.
ALTER TABLE share_run ADD COLUMN page integer NOT NULL DEFAULT 0;
