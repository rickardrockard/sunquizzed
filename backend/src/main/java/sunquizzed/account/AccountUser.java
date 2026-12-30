package sunquizzed.account;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;

/** Who is logged in, as the session keeps it. Each login makes a new one. */
class AccountUser extends DefaultOidcUser {

	private static final long serialVersionUID = 1L;

	private final UUID accountId;
	private final Instant loggedInAt;
	private final long seen;

	/** @param seen what {@link ResetUsers#seen} said before Keycloak was asked for the tokens */
	AccountUser(OidcIdToken token, UUID accountId, Instant loggedInAt, long seen) {
		super(List.copyOf(AuthorityUtils.NO_AUTHORITIES), token);
		this.accountId = accountId;
		this.loggedInAt = loggedInAt;
		this.seen = seen;
	}

	long seen() {
		return seen;
	}

	UUID accountId() {
		return accountId;
	}

	Instant loggedInAt() {
		return loggedInAt;
	}

	String username() {
		return getPreferredUsername();
	}

	/** The id of Keycloak's session, or null. */
	String keycloakSession() {
		return getIdToken().getClaimAsString("sid");
	}

	@Override
	public boolean equals(Object other) {
		return super.equals(other) && other instanceof AccountUser user && accountId.equals(user.accountId);
	}

	@Override
	public int hashCode() {
		return 31 * super.hashCode() + accountId.hashCode();
	}
}
