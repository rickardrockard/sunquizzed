package sunquizzed.account;

import java.time.Duration;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import jakarta.annotation.PreDestroy;

/**
 * Deletes in Keycloak the users of the accounts that are deleted here (ADR 0022): at once, and if
 * that fails, at start and then again and again until it succeeds. What is left to do is in the
 * database. Doing it twice, also at the same moment, does no harm.
 */
@Component
class UserDeletions {

	private static final Logger log = LoggerFactory.getLogger(UserDeletions.class);

	private final AccountRepository repository;
	private final Keycloak keycloak;
	private final DeletedAccounts deleted;
	private final Duration retry;
	/** When to try again is real time. */
	private final ScheduledExecutorService worker = Executors
			.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("user-deletions").daemon().factory());

	UserDeletions(AccountRepository repository, Keycloak keycloak, DeletedAccounts deleted,
			@Value("${sunquizzed.deletion-retry}") Duration retry) {
		this.repository = repository;
		this.keycloak = keycloak;
		this.deleted = deleted;
		this.retry = retry;
	}

	@EventListener(ApplicationReadyEvent.class)
	void start() {
		worker.scheduleWithFixedDelay(this::finishAll, 0, retry.toMillis(), TimeUnit.MILLISECONDS);
	}

	/** Deletes the user, whose account must be marked already. It does not fail: what is left is retried. */
	void finish(String subject) {
		try {
			// Before the mark goes, so that a login of this user never finds neither.
			deleted.addSubject(subject);
			keycloak.deleteUser(subject);
			repository.unmark(subject);
		}
		catch (RuntimeException failure) {
			log.warn("A deleted user is still to be deleted in Keycloak: {}", failure.toString());
		}
	}

	void finishAll() {
		try {
			repository.marked().forEach(this::finish);
		}
		catch (RuntimeException failure) {
			// Caught, or the executor would not run it again.
			log.warn("Could not look for users to delete in Keycloak: {}", failure.toString());
		}
	}

	@PreDestroy
	void stop() {
		worker.shutdownNow();
	}
}
