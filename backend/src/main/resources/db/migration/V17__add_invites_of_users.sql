-- Invites that users hand out (ADR 0025). The number of invites that a user has, free or as a link
-- that works: what is left is this less those links, so one that is cancelled or runs out is back
-- by itself. One that is used, or that the administrator removes, takes 1 from it.
ALTER TABLE account ADD COLUMN invites integer NOT NULL DEFAULT 0;

-- Who made it, null for a request and for the administrator's. It goes with the account.
ALTER TABLE invite ADD COLUMN account_id uuid REFERENCES account (id) ON DELETE CASCADE;
CREATE INDEX invite_account ON invite (account_id);
