package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.json;

import java.net.http.HttpResponse;
import java.sql.DriverManager;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.game.MutableClock;
import tools.jackson.databind.JsonNode;

/**
 * A share of 1.11.0, before info pages, with runs in the middle of a question, closed on a question
 * and on the last one, and finished.
 */
class ShareUpgradeTest extends PostgresTest {

	private static final String SHARE = "00000000-0000-0000-0000-000000000002";
	private static final String TOKEN = "b".repeat(43);
	private static final String CLOSED = "c".repeat(43);
	private static final String CLOSED_ON_LAST = "d".repeat(43);
	private static final String FINISHED = "e".repeat(43);

	private static final FakeKeycloak keycloak = new FakeKeycloak();

	private static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	static {
		postgres.start();
		// The last migration of 1.11.0.
		Flyway.configure()
				.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
				.target("40")
				.load()
				.migrate();
		String question = """
				{"timing":"limit","timeLimitSeconds":3600,"readingTimeSeconds":0,"maxPoints":1000,"design":
				 {"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"}]}]],
				  "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]}}""";
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var statement = connection.createStatement()) {
			statement.execute("""
					INSERT INTO account (id, subject, created_at)
					VALUES ('00000000-0000-0000-0000-000000000001', 'subject-anna', now())""");
			statement.execute("""
					INSERT INTO share (id, account_id, small_islands, version, title, questions, open, last_number,
						created_at)
					VALUES ('%s', '00000000-0000-0000-0000-000000000001', false, 1, 'Old', '[%s,%s]', true, 4,
						now())""".formatted(SHARE, question, question));
			statement.execute("""
					INSERT INTO share_run (share_id, number, token, nickname, nickname_key, removed, question, state,
						step, since, opened_at, draft, scores, points, used_at)
					VALUES ('%s', 1, '%s', 'Bo', 'bo', false, 1, 'QUESTION_OPEN', 1, now(), now(),
						'{"k1":"Os"}', '[]', 0, now())""".formatted(SHARE, TOKEN));
			String right = "{\"share\":1.0,\"points\":1000}";
			String closed = """
					INSERT INTO share_run (share_id, number, token, nickname, nickname_key, removed, question, state,
						step, since, opened_at, answer, answer_elapsed_ms, answer_step, result, scores, points,
						used_at)
					VALUES ('%s', %d, '%s', '%s', '%s', false, %d, 'QUESTION_CLOSED', 1, now(), now(),
						'{"k1":"oslo"}', 100, 1, '{"share":1.0,"points":1000,"maxPoints":1000}', '%s', %d, now())""";
			statement.execute(closed.formatted(SHARE, 2, CLOSED, "Cy", "cy", 1, "[" + right + "]", 1000));
			statement.execute(
					closed.formatted(SHARE, 3, CLOSED_ON_LAST, "Di", "di", 2, "[" + right + "," + right + "]", 2000));
			statement.execute("""
					INSERT INTO share_run (share_id, number, token, nickname, nickname_key, removed, question, state,
						step, since, opened_at, scores, points, finished_at, used_at)
					VALUES ('%s', 4, '%s', 'Ed', 'ed', false, 2, 'FINISHED', 1, now(), now(), '[%s]', 1000, now(),
						now())""".formatted(SHARE, FINISHED, right));
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
	}

	@DynamicPropertySource
	static void settings(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
		registry.add("KEYCLOAK_URL", keycloak::address);
		registry.add("KEYCLOAK_CLIENT_SECRET", () -> FakeKeycloak.SECRET);
	}

	private Browser browser() {
		return new Browser(port(), keycloak, new MutableClock());
	}

	private HttpResponse<String> send(String method, String token, String path, String body) {
		return browser().send(method, "/api/shares/" + SHARE + path, body, "Game-Token", token);
	}

	private JsonNode state() {
		return state(TOKEN);
	}

	private JsonNode state(String token) {
		return json(send("GET", token, "/run", null), 200);
	}

	private void done(String path, String body) {
		done(TOKEN, path, body);
	}

	private void done(String token, String path, String body) {
		var response = send("POST", token, path, body);
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	@Test
	void theRunGoesOnToItsEnd() {
		var open = state();
		assertThat(open.path("state").asString()).isEqualTo("QUESTION_OPEN");
		assertThat(open.at("/draft/k1").asString()).isEqualTo("Os");
		assertThat(open.has("page")).isFalse();

		done("/run/answers", "{\"questionNumber\":1,\"answer\":{\"k1\":\"oslo\"}}");
		assertThat(state().has("nextPage")).isFalse();
		done("/run/advance", "{\"state\":\"QUESTION_CLOSED\",\"questionNumber\":1}");
		done("/run/answers", "{\"questionNumber\":2,\"answer\":{\"k1\":\"oslo\"}}");
		done("/run/advance", "{\"state\":\"QUESTION_CLOSED\",\"questionNumber\":2}");

		assertThat(state().path("state").asString()).isEqualTo("FINISHED");
		assertThat(state().at("/me/points").asInt()).isEqualTo(2000);
		var board = json(browser().get("/api/shares/" + SHARE + "/board"), 200);
		assertThat(board.path("questionCount").asInt()).isEqualTo(2);
		assertThat(board.at("/leaderboard/0/points").asInt()).isEqualTo(2000);
	}

	@Test
	void aRunThatIsClosedOnAQuestionGoesOnToTheNext() {
		var closed = state(CLOSED);
		assertThat(closed.path("state").asString()).isEqualTo("QUESTION_CLOSED");
		assertThat(closed.at("/result/points").asInt()).isEqualTo(1000);
		assertThat(closed.has("page")).isFalse();
		assertThat(closed.has("nextPage")).isFalse();

		done(CLOSED, "/run/advance", "{\"state\":\"QUESTION_CLOSED\",\"questionNumber\":1}");
		assertThat(state(CLOSED).path("state").asString()).isEqualTo("QUESTION_OPEN");
		assertThat(state(CLOSED).path("questionNumber").asInt()).isEqualTo(2);
		done(CLOSED, "/run/answers", "{\"questionNumber\":2,\"answer\":{\"k1\":\"oslo\"}}");
		done(CLOSED, "/run/advance", "{\"state\":\"QUESTION_CLOSED\",\"questionNumber\":2}");

		assertThat(state(CLOSED).path("state").asString()).isEqualTo("FINISHED");
		assertThat(state(CLOSED).at("/me/points").asInt()).isEqualTo(2000);
	}

	@Test
	void aRunThatIsClosedOnTheLastQuestionEnds() {
		var closed = state(CLOSED_ON_LAST);
		assertThat(closed.path("state").asString()).isEqualTo("QUESTION_CLOSED");
		assertThat(closed.path("questionNumber").asInt()).isEqualTo(2);
		assertThat(closed.has("nextPage")).isFalse();

		done(CLOSED_ON_LAST, "/run/advance", "{\"state\":\"QUESTION_CLOSED\",\"questionNumber\":2}");

		assertThat(state(CLOSED_ON_LAST).path("state").asString()).isEqualTo("FINISHED");
		assertThat(state(CLOSED_ON_LAST).at("/me/points").asInt()).isEqualTo(2000);
	}

	@Test
	void aRunThatHadFinishedStaysSo() {
		var finished = state(FINISHED);

		assertThat(finished.path("state").asString()).isEqualTo("FINISHED");
		assertThat(finished.at("/me/points").asInt()).isEqualTo(1000);
		assertThat(finished.at("/me/rank").asInt()).isPositive();
		assertThat(finished.has("page")).isFalse();
		assertThat(finished.has("nextPage")).isFalse();
		var board = json(browser().get("/api/shares/" + SHARE + "/board"), 200);
		assertThat(board.path("leaderboard").valueStream().map(row -> row.path("nickname").asString()))
				.contains("Ed");
	}
}
