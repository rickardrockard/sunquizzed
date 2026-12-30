package sunquizzed.result;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.Queue;
import java.util.UUID;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import jakarta.annotation.PreDestroy;
import sunquizzed.account.Accounts;

/**
 * Saves finished games, one at a time, on a thread of its own: a database that is slow or gone must
 * not hold up any live game. What is not saved yet is in memory only; the saved copy of its game is
 * kept until then, so that a restart hands it over again (ADR 0021).
 */
@Component
class ResultSaver implements GameResults {

	static final Duration RETRY = Duration.ofSeconds(30);

	private static final Logger log = LoggerFactory.getLogger(ResultSaver.class);

	private static class Pending {

		final FinishedGame game;
		Instant due;
		boolean failed;

		Pending(FinishedGame game, Instant due) {
			this.game = game;
			this.due = due;
		}
	}

	private final ResultRepository repository;
	private final Accounts accounts;
	private final TransactionTemplate transaction;
	private final Clock clock;
	private final Queue<Pending> pending = new ConcurrentLinkedQueue<>();
	private final ScheduledExecutorService worker = Executors
			.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("result-saver").daemon().factory());

	ResultSaver(ResultRepository repository, Accounts accounts, TransactionTemplate transaction, Clock clock) {
		this.repository = repository;
		this.accounts = accounts;
		this.transaction = transaction;
		this.clock = clock;
	}

	@Override
	public void save(FinishedGame game) {
		pending.add(new Pending(game, clock.instant()));
		try {
			worker.execute(this::saveDue);
		}
		catch (RejectedExecutionException stopping) {
			log.warn("A game ended while the application stopped; its results are not saved");
		}
	}

	@Override
	public boolean isPending(UUID gameId) {
		return pending.stream().anyMatch(each -> each.game.id().equals(gameId));
	}

	/** When to look for what is due is real time; what is due follows the clock. */
	@EventListener(ApplicationReadyEvent.class)
	void start() {
		worker.scheduleWithFixedDelay(this::saveDue, 1, 1, TimeUnit.SECONDS);
	}

	synchronized void saveDue() {
		for (var each = pending.iterator(); each.hasNext();) {
			Pending next = each.next();
			if (clock.instant().isBefore(next.due)) {
				continue;
			}
			try {
				transaction.executeWithoutResult(status -> write(next.game));
				each.remove();
				if (next.failed) {
					log.info("Saved the results of game {} after all", next.game.id());
				}
			}
			catch (RuntimeException failure) {
				next.due = clock.instant().plus(RETRY);
				String message = "Could not save the results of game {}; trying again in {} seconds";
				if (next.failed) {
					log.warn(message + ": {}", next.game.id(), RETRY.toSeconds(), failure.toString());
				}
				else {
					log.warn(message, next.game.id(), RETRY.toSeconds(), failure);
				}
				next.failed = true;
			}
		}
	}

	/** In one transaction. Accounts that have been deleted since the game get what ADR 0010 says. */
	private void write(FinishedGame game) {
		// Accounts first, then the results: a deletion takes them in that order too.
		var present = Stream.concat(Stream.of(game.host()), game.players().stream().map(FinishedGame.Player::account))
				.filter(Objects::nonNull)
				.distinct()
				.sorted()
				.filter(accounts::holdIfPresent)
				.collect(Collectors.<UUID>toSet());
		repository.lockShared();

		UUID host = game.host() != null && present.contains(game.host()) ? game.host() : null;
		var players = game.players().stream().map(player -> {
			boolean deleted = player.account() != null && !present.contains(player.account());
			UUID account = deleted ? null : player.account();
			// Nobody can see the guests of a game without a host, so nothing about them is kept.
			boolean cleared = deleted || host == null && account == null;
			return new FinishedGame.Player(account, cleared ? null : player.nickname(), player.place(),
					player.points(), cleared ? null : player.answers());
		}).toList();
		if (host == null && players.stream().allMatch(player -> player.account() == null)) {
			return;
		}
		UUID playedQuiz = repository.playedQuiz(game);
		if (repository.insertGame(game, playedQuiz, host)) {
			repository.insertResults(game.id(), players);
		}
	}

	@PreDestroy
	void stop() throws InterruptedException {
		worker.shutdown();
		if (!worker.awaitTermination(5, TimeUnit.SECONDS)) {
			worker.shutdownNow();
		}
		if (!pending.isEmpty()) {
			log.warn("The results of {} games were not saved and are lost", pending.size());
		}
	}
}
