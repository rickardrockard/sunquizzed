package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.titles;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.sql.DriverManager;
import java.sql.SQLException;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.game.MutableClock;

/** A database from M3, with quizzes, is brought up to date by the start of the application. */
class UpgradeTest extends PostgresTest {

	private static final FakeKeycloak keycloak = new FakeKeycloak();

	private static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	static {
		postgres.start();
		// The last migration of M3.
		Flyway.configure()
				.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
				.target("2")
				.load()
				.migrate();
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var statement = connection.createStatement()) {
			statement.execute("""
					INSERT INTO quiz VALUES ('00000000-0000-0000-0000-000000000001', 'From M3', 2, now())""");
			statement.execute("""
					INSERT INTO question VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 1,
					 '0d7835a3-52f2-4291-9a76-09498e903d3f', 20, 1000,
					 '{"content":[{"text":"?"}],
					   "input":{"options":[{"id":"a","text":"A"},{"id":"b","text":"B"}]},
					   "scoring":{"correct":["a"]}}', 1)""");
		}
		catch (SQLException failure) {
			throw new IllegalStateException(failure);
		}
	}

	@Autowired
	private org.springframework.jdbc.core.simple.JdbcClient jdbc;

	@DynamicPropertySource
	static void settings(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
		registry.add("KEYCLOAK_URL", keycloak::address);
		registry.add("KEYCLOAK_CLIENT_SECRET", () -> FakeKeycloak.SECRET);
	}

	@Test
	void theQuizzesAreNobodysUntilTheFirstLogin() {
		var clock = new MutableClock();
		// The application runs on the system clock here, and so must the tokens.
		keycloak.now = java.time.Instant.now();
		var guest = new Browser(port(), keycloak, clock);
		assertProblem(guest.get("/api/quizzes"), 401, "Unauthorized", "login_required");

		var anna = new Browser(port(), keycloak, clock);
		anna.logIn("anna");

		assertThat(titles(anna)).containsExactly("From M3");
		assertThat(jdbc.sql("SELECT count(*) FROM question").query(Long.class).single()).isOne();
	}
}
