package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Quizzes.json;

import java.sql.DriverManager;
import java.sql.SQLException;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.game.MutableClock;

/** A database from M5, with a quiz, is brought up to date by the start of the application. */
@Import(AccountTest.Time.class)
class QuestionTypeUpgradeTest extends PostgresTest {

	private static final String QUIZ = "00000000-0000-0000-0000-000000000001";

	private static final FakeKeycloak keycloak = new FakeKeycloak();

	private static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	static {
		postgres.start();
		Flyway.configure()
				.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
				.target("10")
				.load()
				.migrate();
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var statement = connection.createStatement()) {
			statement.execute("""
					INSERT INTO quiz (id, title, timing, version, updated_at)
					VALUES ('%s', 'From M5', 'speed', 2, now())"""
					.formatted(QUIZ));
			statement.execute("""
					INSERT INTO question (id, quiz_id, position, type_id, time_limit_seconds, max_points, block_values,
							format, reading_time_seconds)
					VALUES (gen_random_uuid(), '%s', 1, '0d7835a3-52f2-4291-9a76-09498e903d3f', 20, 1000,
					 '{"content":[{"text":"?"}],
					   "input":{"options":[{"id":"a","text":"A"},{"id":"b","text":"B"}]},
					   "scoring":{"correct":["a"]}}', 1, 0)""".formatted(QUIZ));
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

	@Test
	void theQuizzesWorkAsBeforeAndTheTypesBelongToNobody() {
		keycloak.now = clock.instant();
		var anna = new Browser(port(), keycloak, clock);
		anna.logIn("anna");

		var types = json(anna.get("/api/question-types"), 200).path("questionTypes");
		assertThat(types)
				.hasSize(jdbc.sql("SELECT count(*) FROM question_type").query(Integer.class).single())
				.allSatisfy(type -> {
			assertThat(type.path("own").asBoolean()).isFalse();
			assertThat(type.path("hidden").asBoolean()).isFalse();
		});
		var quiz = json(anna.get("/api/quizzes/" + QUIZ), 200);
		assertThat(quiz.at("/questions/0/typeId").asString()).isEqualTo("0d7835a3-52f2-4291-9a76-09498e903d3f");
		json(anna.change("PUT", "/api/quizzes/" + QUIZ + "/questions/" + quiz.at("/questions/0/id").asString()
				+ "?version=2", Quizzes.question(quiz.at("/questions/0/id").asString())), 200);
		host(anna, QUIZ);
	}
}
