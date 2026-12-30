package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.json;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.HexFormat;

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
 * An installation from before designs, with a quiz, a host's type, a game under way and a finished
 * one, is brought up to date by the start of the application.
 */
@Import(AccountTest.Time.class)
class DesignUpgradeTest extends PostgresTest {

	private static final String ACCOUNT = "00000000-0000-0000-0000-00000000000a";
	private static final String QUIZ = "00000000-0000-0000-0000-000000000001";
	private static final String TYPE = "00000000-0000-0000-0000-000000000002";
	private static final String GAME = "00000000-0000-0000-0000-000000000003";
	private static final String PLAYED = "00000000-0000-0000-0000-000000000004";
	private static final String TOKEN = "the-host-token-of-before";

	private static final FakeKeycloak keycloak = new FakeKeycloak();
	private static final Browser.User ANNA = Browser.User.of("anna");

	private static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	private static final String VALUES = """
			"content":[{"text":"Capitals?"}],
			"input":{"options":[{"id":"a","text":"Oslo"},{"id":"b","text":"Bergen"}]},
			"scoring":{"correct":["a"]}""";

	/** A question as a game and the history held it: each block with its values merged in. */
	private static final String MERGED = """
			{"content":[{"block":"text","text":"Capitals?"}],
			 "input":{"block":"choice","multiple":false,"options":[{"id":"a","text":"Oslo"},{"id":"b","text":"Bergen"}]},
			 "scoring":{"block":"choice-match","correct":["a"]},
			 "maxPoints":1000,"timing":"speed","timeLimitSeconds":20}""";

	static {
		postgres.start();
		Flyway.configure()
				.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
				.target("17")
				.load()
				.migrate();
		String game = """
				{"quizId":"%s","version":2,"title":"Before","playback":"host","questions":[
				  {"type":{"id":"%s","name":"Mine","content":[{"block":"text"}],
				           "input":{"block":"choice","multiple":false},"scoring":{"block":"choice-match"}},
				   "timing":"speed","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":1000,
				   "values":{%s}}]}""".formatted(QUIZ, TYPE, VALUES);
		String progress = """
				{"pin":"123456","phase":"LOBBY","questionNumber":0,"questionsClosed":0,"rulings":{},
				 "host":{"account":"%s","tokens":["%s"],"hasConnected":true,"removed":false,"firstQuestion":0,"points":0},
				 "players":[]}""".formatted(ACCOUNT, sha256(TOKEN));
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var statement = connection.createStatement()) {
			statement.execute("INSERT INTO account (id, subject, created_at) VALUES ('%s', '%s', now())"
					.formatted(ACCOUNT, ANNA.subject()));
			statement.execute("""
					INSERT INTO question_type (id, name, blocks, format, created_at, owner_id)
					VALUES ('%s', 'Mine', '{"content":[{"block":"text"},{"block":"media"},{"block":"media"}],
					 "input":{"block":"choice","multiple":false},"scoring":{"block":"choice-match"}}', 1, now(), '%s')""".formatted(TYPE, ACCOUNT));
			statement.execute("""
					INSERT INTO quiz (id, title, timing, version, updated_at, owner_id)
					VALUES ('%s', 'Before', 'speed', 2, now(), '%s')""".formatted(QUIZ, ACCOUNT));
			statement.execute("""
					INSERT INTO question (id, quiz_id, position, type_id, time_limit_seconds, max_points, block_values,
							format, reading_time_seconds)
					VALUES (gen_random_uuid(), '%s', 1, '0d7835a3-52f2-4291-9a76-09498e903d3f', 20, 1000,
					 '{%s}', 1, 0)""".formatted(QUIZ, VALUES));
			statement.execute("""
					INSERT INTO saved_game (id, created_at, format, quiz, progress)
					VALUES ('%s', '2100-01-01', 1, '%s', '%s')""".formatted(GAME, game, progress));
			statement.execute("""
					INSERT INTO played_quiz (id, quiz_id, version, title, questions, format)
					VALUES ('%s', '%s', 1, 'Before', '[%s]', 1)""".formatted(PLAYED, QUIZ, MERGED));
			statement.execute("""
					INSERT INTO game (id, played_quiz_id, host_id, finished_at, questions_closed)
					VALUES (gen_random_uuid(), '%s', NULL, now(), 1)""".formatted(PLAYED));
			statement.execute("""
					INSERT INTO game_result (game_id, number, account_id, nickname, place, points, answers, format)
					SELECT id, 1, '%s', 'Anna', 1, 900,
					 '[{"number":1,"answer":{"selected":["a"]},"share":1,"points":900}]', 1 FROM game"""
					.formatted(ACCOUNT));
		}
		catch (SQLException failure) {
			throw new IllegalStateException(failure);
		}
	}

	private static String sha256(String text) {
		try {
			return HexFormat.of()
					.formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
		}
		catch (NoSuchAlgorithmException impossible) {
			throw new IllegalStateException(impossible);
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
	void allOfItReadsAndPlaysAsBefore() throws Exception {
		keycloak.now = clock.instant();
		var anna = new Browser(port(), keycloak, clock);
		anna.returnWith(anna.callback(anna.startLogin(), ANNA));

		var types = json(anna.get("/api/question-types"), 200).path("questionTypes");
		assertThat(types)
				.hasSize(jdbc.sql("SELECT count(*) FROM question_type").query(Integer.class).single());
		var quiz = json(anna.get("/api/quizzes/" + QUIZ), 200);
		assertThat(quiz.at("/questions/0/content/0/text").asString()).isEqualTo("Capitals?");
		assertThat(quiz.at("/questions/0").has("design")).isFalse();

		try (var live = LiveClient.subscribed(port(), TOKEN)) {
			assertThat(live.state().path("quizTitle").asString()).isEqualTo("Before");
		}
		var game = Player.host(anna, QUIZ);
		var guest = new Browser(port(), keycloak, clock);
		String token = Player.join(guest, game, "Bo");
		game.advance("LOBBY", 0);
		Player.answer(guest, game, token, 1, "a");

		var played = json(anna.get("/api/results/played"), 200).at("/games/0/gameId").asString();
		var question = json(anna.get("/api/results/played/" + played), 200).at("/questions/0");
		assertThat(question.at("/solution/correct/0").asString()).isEqualTo("a");
		assertThat(question.at("/content/0/text").asString()).isEqualTo("Capitals?");
		assertThat(question.has("design")).isFalse();
	}
}
