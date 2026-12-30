package sunquizzed.account;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import jakarta.annotation.PreDestroy;

/**
 * Checks Keycloak in the background once the app has started, and again until all is right. The log
 * gets one line for each fault, and one when it is right again. Nothing waits for it: without
 * Keycloak guests play as ever.
 */
@Component
class KeycloakCheck {

	static final Duration RETRY = Duration.ofSeconds(10);
	/** Once a fault is in the log: Keycloak logs each refused login of the client, too. */
	static final Duration RETRY_REPORTED = Duration.ofMinutes(1);
	/** How long a fault that Keycloak answers with lasts before it is reported: Compose sets the secret late. */
	static final Duration ANSWERED_AFTER = Duration.ofSeconds(30);
	/** How long after the start no answer at all is taken for Keycloak still starting. */
	static final Duration SILENT_AFTER = Duration.ofMinutes(2);

	private static final Logger log = LoggerFactory.getLogger(KeycloakCheck.class);

	private final Supplier<Optional<KeycloakDiagnosis.Fault>> diagnosis;
	private final Clock clock;
	private final ScheduledExecutorService worker = Executors
			.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("keycloak-check").daemon().factory());

	private final Instant started;
	/** Only the worker uses these. */
	private String seen;
	private Instant since;
	private String reported;
	private Instant next = Instant.MIN;
	private boolean done;

	@Autowired
	KeycloakCheck(Keycloak keycloak, Clock clock) {
		this(new KeycloakDiagnosis(keycloak.address(), keycloak.realm(), keycloak.clientSecret())::diagnose, clock);
	}

	KeycloakCheck(Supplier<Optional<KeycloakDiagnosis.Fault>> diagnosis, Clock clock) {
		this.diagnosis = diagnosis;
		this.clock = clock;
		this.started = clock.instant();
	}

	@EventListener(ApplicationReadyEvent.class)
	void start() {
		worker.scheduleWithFixedDelay(() -> {
			try {
				check();
			}
			catch (RuntimeException failure) {
				// Thrown on, it would end the checks without a word.
				log.warn("The check of Keycloak failed", failure);
			}
		}, 0, RETRY.toSeconds(), TimeUnit.SECONDS);
	}

	@PreDestroy
	void stop() {
		worker.shutdownNow();
	}

	/** One round, which may do nothing: once all is right, and between the rounds of a reported fault. */
	void check() {
		if (done || clock.instant().isBefore(next)) {
			return;
		}
		var found = diagnosis.get();
		if (found.isEmpty()) {
			done = true;
			log.info(reported == null ? "Keycloak check: all is as the app needs it" : "Keycloak check: right again");
			worker.shutdown();
			return;
		}
		var fault = found.get();
		Instant now = clock.instant();
		next = fault.line().equals(reported) ? now.plus(RETRY_REPORTED) : now;
		if (!fault.line().equals(seen)) {
			seen = fault.line();
			since = now;
			return;
		}
		boolean lasted = fault.silent() ? !now.isBefore(started.plus(SILENT_AFTER))
				: !now.isBefore(since.plus(ANSWERED_AFTER));
		if (lasted && !fault.line().equals(reported)) {
			reported = fault.line();
			log.error("Keycloak check: {}", fault.line());
		}
	}
}
