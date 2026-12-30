package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.answer;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.json;

import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.game.LiveClient;
import sunquizzed.game.MutableClock;

/**
 * A database from before there was a choice of timing, with a quiz that has been played, is brought
 * up to date by the start of the application.
 */
@Import(AccountTest.Time.class)
class TimingUpgradeTest extends PostgresTest {

	private static final String QUIZ = "00000000-0000-0000-0000-000000000001";

	private static final FakeKeycloak keycloak = new FakeKeycloak();

	private static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	/** As saved before: no timing. */
	private static final String SAVED = """
			[{"maxPoints":1000,"timeLimitSeconds":20,"content":[{"block":"text","text":"?"}],
			  "input":{"block":"choice","multiple":true,"options":[{"id":"a","text":"A"},{"id":"b","text":"B"}]},
			  "scoring":{"block":"choice-match","correct":["a"]}}]""";

	static {
		postgres.start();
		Flyway.configure()
				.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
				.target("7")
				.load()
				.migrate();
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var statement = connection.createStatement()) {
			statement.execute("""
					INSERT INTO quiz (id, title, version, updated_at) VALUES ('%s', 'Before', 2, now())"""
					.formatted(QUIZ));
			statement.execute("""
					INSERT INTO question VALUES (gen_random_uuid(), '%s', 1, '0d7835a3-52f2-4291-9a76-09498e903d3f',
					 20, 1000,
					 '{"content":[{"text":"?"}],
					   "input":{"options":[{"id":"a","text":"A"},{"id":"b","text":"B"}]},
					   "scoring":{"correct":["a"]}}', 1, 0)""".formatted(QUIZ));
			statement.execute("""
					INSERT INTO played_quiz VALUES (gen_random_uuid(), '%s', 2, 'Before', '%s', 1)"""
					.formatted(QUIZ, SAVED));
		}
		catch (SQLException failure) {
			throw new IllegalStateException(failure);
		}
	}

	@Autowired
	private MutableClock clock;

	@Autowired
	private JdbcClient jdbc;

	@DynamicPropertySource
	static void settings(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
		registry.add("KEYCLOAK_URL", keycloak::address);
		registry.add("KEYCLOAK_CLIENT_SECRET", () -> FakeKeycloak.SECRET);
	}

	private Browser loggedIn(String name) {
		var browser = new Browser(port(), keycloak, clock);
		browser.logIn(name);
		return browser;
	}

	@Test
	void theQuizzesPlayAsBeforeAndARunningGameKeepsItsTiming() throws Exception {
		keycloak.now = clock.instant();
		var anna = loggedIn("anna");

		var quiz = json(anna.get("/api/quizzes/" + QUIZ), 200);
		assertThat(quiz.path("timing").asString()).isEqualTo("speed");
		assertThat(quiz.at("/questions/0/timing").isNull()).isTrue();

		var game = host(anna, QUIZ);
		// The game holds what the quiz said when it started.
		json(anna.change("PATCH", "/api/quizzes/" + QUIZ + "?version=3", "{\"timing\":\"none\"}"), 200);
		var bo = loggedIn("bo");
		String token = join(bo, game, "Bo");
		game.advance("LOBBY", 0);
		try (var live = LiveClient.subscribed(port(), token)) {
			var question = live.state().path("question");
			assertThat(question.path("timing").asString()).isEqualTo("speed");
			assertThat(question.path("timeLimitMillis").asLong()).isEqualTo(20_000);
		}
		clock.advance(Duration.ofSeconds(10));
		// The first option, which is the right one, by its new id.
		answer(bo, game, token, 1, quiz.at("/questions/0/design/asks/0/right/0").asString());
		game.finish();

		awaitSaved();
		var mine = json(bo.get("/api/results/played"), 200).path("games").get(0);
		assertThat(mine.path("points").asInt()).isEqualTo(750);
		var detail = json(bo.get("/api/results/played/" + mine.path("gameId").asString()), 200);
		assertThat(detail.at("/questions/0/points").asInt()).isEqualTo(750);
		// The questions saved before the upgrade are those of a version of their own, and keep
		// having no timing.
		assertThat(jdbc.sql("SELECT count(*) FROM played_quiz").query(Integer.class).single()).isEqualTo(2);
		assertThat(jdbc.sql("SELECT questions::text FROM played_quiz WHERE version = 2").query(String.class).single())
				.doesNotContain("timing");
	}

	private void awaitSaved() throws InterruptedException {
		Instant until = Instant.now().plusSeconds(15);
		while (jdbc.sql("SELECT count(*) FROM game").query(Integer.class).single() == 0) {
			assertThat(Instant.now()).as("saved in time").isBefore(until);
			Thread.sleep(20);
		}
	}
}
