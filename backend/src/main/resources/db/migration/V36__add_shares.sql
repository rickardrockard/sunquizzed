-- Quizzes shared by a link, and each run of them (ADR 0034), owned by the module of sharing.
CREATE TABLE share (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
    -- The quiz that was copied; it may be changed or gone since. Or a ready-made one.
    quiz_id uuid,
    ready_id text,
    language text,
    small_islands boolean NOT NULL,
    version integer NOT NULL,
    title text NOT NULL,
    questions jsonb NOT NULL,
    open boolean NOT NULL,
    last_number integer NOT NULL,
    created_at timestamptz NOT NULL
);
CREATE INDEX share_account ON share (account_id, created_at);

-- The files that a share shows, which stay while it does.
CREATE TABLE share_file (
    share_id uuid NOT NULL REFERENCES share (id) ON DELETE CASCADE,
    name text NOT NULL,
    PRIMARY KEY (share_id, name)
);

CREATE TABLE share_run (
    share_id uuid NOT NULL REFERENCES share (id) ON DELETE CASCADE,
    number integer NOT NULL,
    account_id uuid REFERENCES account (id) ON DELETE SET NULL,
    join_id uuid,
    token text NOT NULL UNIQUE,
    nickname text,
    nickname_key text,
    -- Taken off the scoreboard. The row stays, so that there is no new run for the same one.
    removed boolean NOT NULL,
    question integer NOT NULL,
    state text NOT NULL,
    step integer NOT NULL,
    since timestamptz NOT NULL,
    opened_at timestamptz,
    -- The answer and draft of the current question only.
    answer jsonb,
    answer_elapsed_ms bigint,
    answer_step integer,
    draft jsonb,
    draft_elapsed_ms bigint,
    draft_after timestamptz,
    result jsonb,
    scores jsonb NOT NULL,
    points integer NOT NULL,
    finished_at timestamptz,
    used_at timestamptz NOT NULL,
    PRIMARY KEY (share_id, number),
    UNIQUE (share_id, account_id),
    UNIQUE (share_id, join_id),
    UNIQUE (share_id, nickname_key)
);
CREATE INDEX share_run_board ON share_run (share_id, points DESC) WHERE finished_at IS NOT NULL AND NOT removed;
CREATE INDEX share_run_account ON share_run (account_id);
CREATE INDEX share_run_unfinished ON share_run (used_at) WHERE finished_at IS NULL;
