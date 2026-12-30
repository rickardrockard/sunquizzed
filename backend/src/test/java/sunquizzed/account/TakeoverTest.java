package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.create;
import static sunquizzed.account.Quizzes.ownerless;
import static sunquizzed.account.Quizzes.titles;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.sql.Connection;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import javax.sql.DataSource;

import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Quizzes without an owner go to the earliest account, at each of its logins. */
class TakeoverTest extends AccountTest {

	@Autowired
	DataSource database;

	@Test
	void theEarliestAccountTakesThemAtEachOfItsLoginsAndNoOtherDoes() {
		String first = ownerless(jdbc, "Before login");

		var anna = browser();
		anna.logIn("anna");

		assertThat(titles(anna)).containsExactly("Before login");
		assertThat(ownerless(jdbc)).isEmpty();

		ownerless(jdbc, "Since");
		pass(Duration.ofMinutes(1));
		var bo = browser();
		bo.logIn("bo");
		bo.logIn("bo");

		assertThat(titles(bo)).isEmpty();
		assertProblem(bo.get("/api/quizzes/" + first), 404, "Not Found", "quiz_not_found");
		assertThat(ownerless(jdbc)).containsExactly("Since");

		create(bo, "Bo's own");
		browser().logIn("anna");
		assertThat(titles(anna)).containsExactly("Before login", "Since");
		assertThat(ownerless(jdbc)).isEmpty();
		assertThat(titles(bo)).containsExactly("Bo's own");
	}

	/** By creation, which the clock may not show. */
	@Test
	void anAccountMadeAfterTheClockWasSetBackIsNotTheEarliest() {
		browser().logIn("anna");
		pass(Duration.ofDays(-1));
		ownerless(jdbc, "Ownerless");

		var bo = browser();
		bo.logIn("bo");

		assertThat(titles(bo)).isEmpty();
		assertThat(ownerless(jdbc)).containsExactly("Ownerless");
	}

	/** Both returns wait at the lock of the logins, and are then let go together. */
	@RepeatedTest(5)
	void ofTwoFirstLoginsAtTheSameTimeOneGetsAll() throws Exception {
		for (int i = 0; i < 5; i++) {
			ownerless(jdbc, "Quiz " + i);
		}
		var browsers = List.of(browser(), browser());
		var callbacks = IntStream.range(0, 2)
				.mapToObj(i -> browsers.get(i)
						.callback(browsers.get(i).startLogin(), Browser.User.of("user-" + i + "-" + UUID.randomUUID())))
				.toList();

		try (var threads = Executors.newFixedThreadPool(2)) {
			List<Future<?>> returns;
			try (var connection = database.getConnection()) {
				lockLogins(connection);
				returns = IntStream.range(0, 2)
						.<Future<?>>mapToObj(i -> threads.submit(() -> browsers.get(i).returnWith(callbacks.get(i))))
						.toList();
				awaitWaiting(2);
				connection.commit();
			}
			for (var done : returns) {
				done.get(20, TimeUnit.SECONDS);
			}
		}

		List<Integer> counts = browsers.stream().map(browser -> titles(browser).size()).sorted().toList();
		assertThat(counts).containsExactly(0, 5);
		assertThat(jdbc.sql("""
				SELECT count(*) FROM quiz
				WHERE owner_id IS DISTINCT FROM (SELECT id FROM account ORDER BY created_at LIMIT 1)""")
				.query(Long.class)
				.single()).isZero();
	}

	@Test
	void manyFirstLoginsAtOnceGiveOneOwner() throws Exception {
		ownerless(jdbc, "Ownerless");
		var browsers = IntStream.range(0, 20).mapToObj(i -> browser()).toList();
		var returns = IntStream.range(0, 20).mapToObj(i -> {
			var callback = browsers.get(i).callback(browsers.get(i).startLogin(), Browser.User.of("crowd-" + i));
			return (Callable<Object>) () -> browsers.get(i).returnWith(callback);
		}).toList();

		try (var threads = Executors.newFixedThreadPool(20)) {
			for (var done : threads.invokeAll(returns, 30, TimeUnit.SECONDS)) {
				done.get();
			}
		}

		assertThat(browsers.stream().mapToInt(browser -> titles(browser).size()).sum()).isEqualTo(1);
	}

	private static void lockLogins(Connection connection) throws Exception {
		connection.setAutoCommit(false);
		try (var statement = connection.createStatement()) {
			statement.execute("SELECT pg_advisory_xact_lock(hashtext('sunquizzed-login'))");
		}
	}
}
