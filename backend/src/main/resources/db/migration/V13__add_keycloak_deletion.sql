-- Users of Keycloak whose account is deleted here and who are not yet known to be gone there
-- (ADR 0022). A row is committed with the deletion of the account, and removed once Keycloak has
-- deleted the user. Owned by the module of the accounts.
CREATE TABLE keycloak_deletion (
    -- Keycloak's "sub" claim.
    subject text PRIMARY KEY
);
