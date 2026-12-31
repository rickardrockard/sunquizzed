-- The users whose password the administrator has set, until they have linked Google anew (ADR 0035).
CREATE TABLE password_reset (
    subject TEXT PRIMARY KEY,
    reset_at TIMESTAMPTZ NOT NULL
);
