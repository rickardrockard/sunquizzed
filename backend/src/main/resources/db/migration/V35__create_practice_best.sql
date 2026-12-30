-- The best result of practising alone (ADR 0034), owned by the module of practice: one for each
-- account and quiz, a ready-made one with and without small islands apart. Gone with either.
CREATE TABLE practice_best (
    account_id uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
    quiz_id uuid REFERENCES quiz (id) ON DELETE CASCADE,
    ready_id text,
    -- Always false for an own quiz.
    small_islands boolean NOT NULL,
    version integer NOT NULL,
    right_parts integer NOT NULL,
    parts integer NOT NULL,
    points integer NOT NULL,
    max_points integer NOT NULL,
    at timestamptz NOT NULL,
    CHECK ((quiz_id IS NULL) <> (ready_id IS NULL)),
    UNIQUE NULLS NOT DISTINCT (account_id, quiz_id, ready_id, small_islands)
);
CREATE INDEX practice_best_quiz ON practice_best (quiz_id);
