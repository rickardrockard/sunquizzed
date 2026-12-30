package sunquizzed.account;

import java.util.UUID;

/**
 * An account is being deleted. Published inside the transaction of the deletion, while the account
 * still exists and nothing else can add to what it has. A listener removes or clears all that refers
 * to the account. The deletion, and then Keycloak's, only happen if every listener succeeds.
 */
public record AccountDeleted(UUID accountId) {
}
