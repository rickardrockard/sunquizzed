-- Finished games (ADR 0010), owned by the module of the results.

-- A quiz as it was played, one row for all games of that version of it. No reference to the quiz:
-- it may be edited or deleted. Kept only as long as a game refers to it.
CREATE TABLE played_quiz (
    id uuid PRIMARY KEY,
    quiz_id uuid NOT NULL,
    version integer NOT NULL,
    title text NOT NULL,
    -- The questions as they were played, each block with its values.
    questions jsonb NOT NULL,
    format integer NOT NULL CHECK (format = 1),
    UNIQUE (quiz_id, version)
);

-- The module of the results clears them when an account is deleted. SET NULL only keeps a deletion
-- by hand, as the browser tests make, from being refused.
CREATE TABLE game (
    id uuid PRIMARY KEY,
    played_quiz_id uuid NOT NULL REFERENCES played_quiz (id),
    host_id uuid REFERENCES account (id) ON DELETE SET NULL,
    finished_at timestamptz NOT NULL,
    -- The questions that closed, which are the first ones.
    questions_closed integer NOT NULL
);
CREATE INDEX game_host ON game (host_id, finished_at, id);
CREATE INDEX game_played_quiz ON game (played_quiz_id);

CREATE TABLE game_result (
    game_id uuid NOT NULL REFERENCES game (id) ON DELETE CASCADE,
    -- In the order that the players joined.
    number integer NOT NULL,
    -- None for a guest, and after the account is deleted.
    account_id uuid REFERENCES account (id) ON DELETE SET NULL,
    -- Cleared, as are the answers, when the player may no longer be told apart.
    nickname text,
    place integer NOT NULL,
    points integer NOT NULL,
    -- Answer, share and points for each closed question that the player was in.
    answers jsonb,
    format integer NOT NULL CHECK (format = 1),
    PRIMARY KEY (game_id, number),
    UNIQUE (game_id, account_id)
);
CREATE INDEX game_result_account ON game_result (account_id);
