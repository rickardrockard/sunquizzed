-- A user who has logged in. Keycloak keeps the user name and password (ADR 0010).
CREATE TABLE account (
    id uuid PRIMARY KEY,
    -- Keycloak's "sub" claim.
    subject text NOT NULL UNIQUE,
    -- The latest nickname used in a game; none before the first.
    nickname text,
    created_at timestamptz NOT NULL
);
