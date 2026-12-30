-- A running game, so that it goes on after a restart (ADR 0021).
CREATE TABLE saved_game (
    id uuid PRIMARY KEY,
    created_at timestamptz NOT NULL,
    -- Of the two columns below, so that a later version can tell what it reads.
    format integer NOT NULL,
    -- Never changes, so an update leaves it alone.
    quiz jsonb NOT NULL,
    progress jsonb NOT NULL
);
