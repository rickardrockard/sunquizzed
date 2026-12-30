package sunquizzed.account;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

import org.springframework.stereotype.Component;

/**
 * Whose password has been reset since the backend started, which ends their sessions (ADR 0024).
 * Resets are counted rather than timed: a login is older than a reset if it was asking Keycloak
 * for its tokens before the reset, also when it gets its session after.
 */
@Component
class ResetUsers {

	private final AtomicLong resets = new AtomicLong();
	/** By user of Keycloak: the number of the latest reset. */
	private final Map<String, Long> latest = new ConcurrentHashMap<>();

	/** How many resets there have been: a login asks this before it asks Keycloak for its tokens. */
	long seen() {
		return resets.get();
	}

	/** Call it when the user's sessions in Keycloak are over. */
	void reset(String subject) {
		latest.merge(subject, resets.incrementAndGet(), Math::max);
	}

	/** Whether a login that had seen so many resets is over. */
	boolean isOver(String subject, long seen) {
		return latest.getOrDefault(subject, 0L) > seen;
	}
}
