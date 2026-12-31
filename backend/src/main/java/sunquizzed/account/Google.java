package sunquizzed.account;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Login with Google (ADR 0035). Keycloak does it; the app only offers it, and nothing of it is said
 * or served without the variable.
 */
@Component
class Google {

	/** The alias of the identity provider in the realm. */
	static final String PROVIDER = "google";

	private final boolean on;

	Google(@Value("${GOOGLE_CLIENT_ID:}") String clientId) {
		this.on = !clientId.isBlank();
	}

	boolean on() {
		return on;
	}

	/** The value of {@code "google"} in an answer: not there when off. */
	Boolean said() {
		return on ? true : null;
	}
}
