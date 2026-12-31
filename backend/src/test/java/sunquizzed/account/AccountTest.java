package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.game.MutableClock;

/** The application with a real PostgreSQL, a Keycloak that the test controls, and its own clock. */
@Import(AccountTest.Time.class)
abstract class AccountTest extends PostgresTest {

	static final FakeKeycloak keycloak = new FakeKeycloak();

	/** Each context that the tests keep has its own pool here, together more than the usual 100. */
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE)
			.withCommand("postgres", "-c", "fsync=off", "-c", "max_connections=300");

	static {
		// One for all the classes here, removed by Testcontainers at the end of the run.
		postgres.start();
	}

	@TestConfiguration(proxyBeanMethods = false)
	static class Time {

		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock();
		}
	}

	@Autowired
	MutableClock clock;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	TransactionTemplate transaction;

	@DynamicPropertySource
	static void settings(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
		registry.add("KEYCLOAK_URL", keycloak::address);
		registry.add("KEYCLOAK_CLIENT_SECRET", () -> FakeKeycloak.SECRET);
		// Tests of retrying ask for it themselves: nothing happens behind the back of the others.
		registry.add("sunquizzed.deletion-retry", () -> "1h");
		// The same for files: an application with another folder would take their rows away.
		registry.add("sunquizzed.media.tidy", () -> false);
	}

	/**
	 * Each test starts without accounts and quizzes, so that it knows which account is earliest.
	 * Results may be on their way all the while: a new context hands over the finished games that it
	 * loads. Holding the accounts first, as a deletion does, waits for a saving under way and holds
	 * off later ones until the accounts are gone.
	 */
	@BeforeEach
	void start() {
		transaction.executeWithoutResult(status -> {
			jdbc.sql("SELECT id FROM account FOR UPDATE").query().listOfRows();
			jdbc.sql("DELETE FROM game").update();
			jdbc.sql("DELETE FROM played_quiz").update();
			jdbc.sql("DELETE FROM quiz").update();
			jdbc.sql("DELETE FROM account").update();
		});
		keycloak.now = clock.instant();
	}

	@AfterEach
	void reset() {
		keycloak.reset();
		jdbc.sql("DELETE FROM keycloak_deletion").update();
		jdbc.sql("DELETE FROM password_reset").update();
		jdbc.sql("DELETE FROM registration").update();
		jdbc.sql("DELETE FROM invite").update();
	}

	void pass(Duration time) {
		clock.advance(time);
		keycloak.now = clock.instant();
	}

	Browser browser() {
		return new Browser(port(), keycloak, clock);
	}

	/** Waits until this many statements wait for a lock of the database. */
	void awaitWaiting(int count) {
		long until = System.nanoTime() + Duration.ofSeconds(3).toNanos();
		while (jdbc.sql("SELECT count(*) FROM pg_locks WHERE NOT granted").query(Integer.class).single() < count) {
			assertThat(System.nanoTime()).as("%s statements waiting for a lock", count).isLessThan(until);
			Thread.onSpinWait();
		}
	}
}
