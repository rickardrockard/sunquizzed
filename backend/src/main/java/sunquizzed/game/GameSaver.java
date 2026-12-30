package sunquizzed.game;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.TransactionTemplate;

import jakarta.annotation.PreDestroy;
import sunquizzed.account.AccountDeleted;
import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.result.GameResults;
import tools.jackson.databind.json.JsonMapper;

/**
 * Keeps the running games in the database (ADR 0021): saves those that have changed, on a thread of
 * its own, and loads them at the start. A game's lock is held only while it is copied, never while
 * the database is waited for.
 *
 * <p>A saved game holds nicknames and answers: no log line may quote a row.
 */
@Component
class GameSaver implements SmartInitializingSingleton {

	/** How often the changed games are saved: what a crash can lose. */
	static final Duration INTERVAL = Duration.ofMillis(500);

	private static final Logger log = LoggerFactory.getLogger(GameSaver.class);

	private final GameStore store;
	private final JdbcClient jdbc;
	private final TransactionTemplate transaction;
	private final JsonMapper json;
	private final Clock clock;
	private final GameResults results;
	private final Accounts accounts;
	/** The games that have a row. */
	private final Set<UUID> rows = ConcurrentHashMap.newKeySet();
	private volatile boolean failing;
	private final ScheduledExecutorService worker = Executors
			.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("game-saver").daemon().factory());

	GameSaver(GameStore store, JdbcClient jdbc, TransactionTemplate transaction, JsonMapper json, Clock clock,
			GameResults results, Accounts accounts) {
		this.store = store;
		this.jdbc = jdbc;
		this.transaction = transaction;
		this.json = json;
		this.clock = clock;
		this.results = results;
		this.accounts = accounts;
	}

	/** After Flyway, and before the web server takes requests: a token not known would be forgotten. */
	@Override
	public void afterSingletonsInstantiated() {
		load();
		// When to look is real time.
		worker.scheduleWithFixedDelay(this::save, INTERVAL.toMillis(), INTERVAL.toMillis(), TimeUnit.MILLISECONDS);
	}

	/**
	 * Adds the saved games to the store. A row that cannot be read is skipped, and deleted if it is
	 * as old as a game can be. It fails if the database does: without the games, players would lose
	 * their tokens.
	 */
	synchronized void load() {
		Instant now = clock.instant();
		// The newest first: of two with one PIN, the older one is over.
		List<Row> found = jdbc
				.sql("SELECT id, created_at, format, quiz, progress FROM saved_game ORDER BY created_at DESC")
				.query((row, number) -> Row.of(row))
				.list();
		int loaded = 0;
		for (Row row : found) {
			try {
				restore(row, now);
				loaded++;
			}
			catch (RuntimeException failure) {
				boolean old = !now.isBefore(row.createdAt().plus(GameService.MAX_AGE));
				// The kind of failure only: its message can quote the row.
				log.error("Saved game {} cannot be read and is {} ({})", row.id(), old ? "deleted" : "skipped",
						failure.getClass().getName());
				if (old) {
					delete(row.id());
				}
			}
		}
		if (loaded > 0) {
			log.info("Loaded {} saved games", loaded);
		}
	}

	private record Row(UUID id, Instant createdAt, int format, String quiz, String progress) {

		static Row of(ResultSet row) throws SQLException {
			return new Row(row.getObject("id", UUID.class),
					row.getObject("created_at", OffsetDateTime.class).toInstant(), row.getInt("format"),
					row.getString("quiz"), row.getString("progress"));
		}
	}

	private void restore(Row row, Instant now) {
		if (row.format() != SavedGame.FORMAT) {
			throw new IllegalStateException("Unknown format");
		}
		var saved = new SavedGame(row.id(), row.createdAt(), json.readValue(row.quiz(), QuizCopy.class),
				json.readValue(row.progress(), SavedGame.Progress.class));
		Game game = saved.restore(now);
		if (!store.add(game)) {
			throw new IllegalStateException("The PIN is taken");
		}
		game.everyone.forEach(store::addToken);
		rows.add(row.id());
	}

	/** Saves every game that has changed, and removes the rows of those that are gone. */
	synchronized void save() {
		var live = new HashSet<UUID>();
		for (Game game : store.all()) {
			live.add(game.id);
		}
		for (Game game : store.all()) {
			try {
				save(game);
			}
			catch (ApiException beingDeleted) {
				// An account in the game is being deleted: the next turn knows how that went.
				game.unsaved = true;
			}
			catch (RuntimeException failure) {
				game.unsaved = true;
				failed(failure);
				// Without a database, the other games would only wait for it too.
				if (failure instanceof TransactionException || failure instanceof DataAccessResourceFailureException) {
					return;
				}
			}
		}
		for (UUID id : Set.copyOf(rows)) {
			// Kept until the history has the results, so that a restart hands them over again.
			if (!live.contains(id) && !results.isPending(id)) {
				try {
					delete(id);
					rows.remove(id);
				}
				catch (RuntimeException failure) {
					failed(failure);
					return;
				}
			}
		}
	}

	private void failed(RuntimeException failure) {
		if (!failing) {
			log.warn("Could not save running games; trying again until it works", failure);
		}
		failing = true;
	}

	private void save(Game game) {
		SavedGame saved;
		game.lock.lock();
		try {
			if (!game.unsaved || game.ended || game.trial) {
				return;
			}
			game.unsaved = false;
			saved = SavedGame.of(game);
		}
		finally {
			game.lock.unlock();
		}
		boolean written = Boolean.TRUE.equals(transaction.execute(status -> write(saved)));
		if (written) {
			rows.add(saved.id());
		}
		else {
			// The row is not there any more: written whole at the next turn.
			rows.remove(saved.id());
			game.unsaved = true;
		}
		if (failing) {
			failing = false;
			log.info("Running games are saved again");
		}
	}

	private boolean write(SavedGame saved) {
		// Accounts first, then the row, as a deletion does. Each that is here stays until the commit.
		Set<UUID> gone = saved.progress()
				.accounts()
				.stream()
				.filter(account -> !accounts.holdIfPresent(account))
				.collect(Collectors.toSet());
		SavedGame.Progress progress = gone.isEmpty() ? saved.progress() : saved.progress().forget(gone);
		String written = json.writeValueAsString(progress);
		if (rows.contains(saved.id())) {
			return jdbc.sql("UPDATE saved_game SET progress = ?::jsonb WHERE id = ?")
					.params(written, saved.id())
					.update() == 1;
		}
		jdbc.sql("""
				INSERT INTO saved_game (id, created_at, format, quiz, progress) VALUES (?, ?, ?, ?::jsonb, ?::jsonb)
				ON CONFLICT (id) DO UPDATE SET progress = excluded.progress""")
				.params(saved.id(), saved.createdAt().atOffset(ZoneOffset.UTC), SavedGame.FORMAT,
						json.writeValueAsString(saved.quiz()), written)
				.update();
		return true;
	}

	/**
	 * Takes a deleted account out of the saved games, in the transaction of the deletion, so that it
	 * is gone from them even if the backend stops right after. The running game keeps it, and
	 * {@link #write} leaves it out from then on. Not synchronized: a save that holds the monitor may
	 * be waiting for the account.
	 */
	@EventListener
	void deleted(AccountDeleted deletion) {
		UUID account = deletion.accountId();
		List<Row> found = jdbc.sql("""
				SELECT id, created_at, format, quiz, progress FROM saved_game
				WHERE strpos(progress::text, ?) > 0 ORDER BY id FOR UPDATE""")
				.param(account.toString())
				.query((row, number) -> Row.of(row))
				.list();
		for (Row row : found) {
			String progress;
			try {
				if (row.format() != SavedGame.FORMAT) {
					throw new IllegalStateException("Unknown format");
				}
				progress = json.writeValueAsString(
						json.readValue(row.progress(), SavedGame.Progress.class).forget(Set.of(account)));
			}
			catch (RuntimeException failure) {
				// It could not be loaded either, and the deletion must not depend on it.
				log.error("Saved game {} cannot be read and is deleted ({})", row.id(), failure.getClass().getName());
				delete(row.id());
				continue;
			}
			jdbc.sql("UPDATE saved_game SET progress = ?::jsonb WHERE id = ?").params(progress, row.id()).update();
		}
	}

	private void delete(UUID id) {
		jdbc.sql("DELETE FROM saved_game WHERE id = ?").param(id).update();
	}

	/**
	 * An orderly stop loses no change that can be saved. Without a database it does not wait for one:
	 * a stop is not given much time.
	 */
	@PreDestroy
	void stop() throws InterruptedException {
		worker.shutdown();
		if (!failing && worker.awaitTermination(2, TimeUnit.SECONDS)) {
			save();
		}
		worker.shutdownNow();
	}
}
