package sunquizzed.account;

import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

/**
 * What has been deleted since the backend started. Sessions, and logins under way, live in memory
 * (ADR 0011), so a restart ends those that this would refuse.
 */
@Component
class DeletedAccounts {

	/** Whose sessions are over. */
	private final Set<UUID> accounts = ConcurrentHashMap.newKeySet();
	/**
	 * Users of Keycloak, who never come back: it does not use an id twice. The database marks those
	 * that are not deleted there yet, and this also knows those that are.
	 */
	private final Set<String> subjects = ConcurrentHashMap.newKeySet();

	void addAccount(UUID accountId) {
		accounts.add(accountId);
	}

	boolean hasAccount(UUID accountId) {
		return accounts.contains(accountId);
	}

	void addSubject(String subject) {
		subjects.add(subject);
	}

	boolean hasSubject(String subject) {
		return subjects.contains(subject);
	}
}
