package sunquizzed.share;

import java.time.Clock;
import java.time.Duration;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import jakarta.annotation.PreDestroy;
import sunquizzed.account.AccountDeleted;

/** What goes with time and with accounts. */
@Component
class ShareCleanup {

	static final Duration UNFINISHED_KEPT = Duration.ofDays(30);

	private static final Logger log = LoggerFactory.getLogger(ShareCleanup.class);

	private final ShareRepository repository;
	private final Clock clock;
	private final ScheduledExecutorService worker = Executors
			.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("share-cleanup").daemon().factory());

	ShareCleanup(ShareRepository repository, Clock clock) {
		this.repository = repository;
		this.clock = clock;
	}

	/** Its shares go by themselves, with the account. */
	@EventListener
	@Transactional(propagation = Propagation.MANDATORY)
	void deleted(AccountDeleted deletion) {
		repository.forget(deletion.accountId());
	}

	@EventListener(ApplicationReadyEvent.class)
	void start() {
		// Only when to look is real time: ages are by the clock.
		worker.scheduleWithFixedDelay(this::run, 0, 1, TimeUnit.HOURS);
	}

	/** Removes unfinished runs that have not been used for long. */
	void removeUnused() {
		repository.deleteUnfinished(clock.instant().minus(UNFINISHED_KEPT));
	}

	private void run() {
		try {
			removeUnused();
		}
		catch (RuntimeException failure) {
			// Caught, or the executor would not run it again.
			log.warn("Could not remove unused runs: {}", failure.toString());
		}
	}

	@PreDestroy
	void stop() {
		worker.shutdownNow();
	}
}
