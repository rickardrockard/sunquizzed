-- Requests for an invite and the invites themselves, in one table (ADR 0025). Owned by the module
-- of the accounts.
CREATE TABLE invite (
    id           uuid PRIMARY KEY,
    email        text,
    -- Null if the administrator made it.
    requested_at timestamptz,
    -- The SHA-256 of the token in the link. Both null until there is a link.
    token_hash   bytea UNIQUE,
    expires_at   timestamptz,
    CHECK ((token_hash IS NULL) = (expires_at IS NULL))
);

-- One row for an address, whatever its case.
CREATE UNIQUE INDEX invite_email ON invite (lower(email));

-- Null for the accounts from before, and for those made without an invite.
ALTER TABLE account ADD COLUMN email text;
