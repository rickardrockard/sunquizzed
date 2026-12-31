package sunquizzed.account;

import java.time.Clock;
import java.time.Instant;

import org.springframework.stereotype.Component;

/**
 * The invariant of ADR 0035: once the administrator has set a user's password, the user has a link to
 * Google only if it was made anew by "Koppla Google" in the app, after that. Any other link is removed
 * where the app comes upon it: at a login, and on "Mitt konto". Nothing here depends on when or how
 * Keycloak wrote it, and what is remembered is in the database.
 */
@Component
class GoogleAfterReset {

	private final AccountRepository repository;
	private final Keycloak keycloak;
	private final Google google;
	private final Clock clock;

	GoogleAfterReset(AccountRepository repository, Keycloak keycloak, Google google, Clock clock) {
		this.repository = repository;
		this.keycloak = keycloak;
		this.google = google;
		this.clock = clock;
	}

	/** Call it before the password is set. */
	void passwordReset(String subject) {
		repository.noteReset(subject, clock.instant());
	}

	/**
	 * Whether a login of this user must be refused: there is a link that does not count, which is
	 * removed, and every session of the user is ended. Also a login with the password is refused then,
	 * once, as the two cannot be told apart. While Google is off nobody came in by it, and the link is
	 * only removed.
	 *
	 * @param linking who pressed "Koppla Google" and when, if this login is the return from that,
	 *     and Keycloak says that it linked; otherwise null. It counts only for that same user
	 */
	boolean refuses(String subject, LoginRequests.Linking linking) {
		Instant reset = repository.resetAt(subject).orElse(null);
		if (reset == null || !keycloak.hasLink(subject, Google.PROVIDER)) {
			return false;
		}
		if (linking != null && linking.subject().equals(subject) && linking.at().isAfter(reset)) {
			repository.forgetReset(subject, reset);
			return false;
		}
		keycloak.removeLink(subject, Google.PROVIDER);
		if (!google.on()) {
			return false;
		}
		keycloak.logOut(subject);
		return true;
	}

	/** Whether the user has a link to Google that counts. One that does not is removed. */
	boolean linked(String subject) {
		if (!keycloak.hasLink(subject, Google.PROVIDER)) {
			return false;
		}
		if (repository.resetAt(subject).isEmpty()) {
			return true;
		}
		keycloak.removeLink(subject, Google.PROVIDER);
		return false;
	}
}
