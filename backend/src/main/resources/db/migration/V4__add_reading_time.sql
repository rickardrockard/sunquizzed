-- Seconds that a question is shown before its options, 0 to 60. Questions from before this get the
-- 3 seconds that all had. The default is dropped again: every write states the value.
ALTER TABLE question ADD COLUMN reading_time_seconds integer NOT NULL DEFAULT 3;
ALTER TABLE question ALTER COLUMN reading_time_seconds DROP DEFAULT;
