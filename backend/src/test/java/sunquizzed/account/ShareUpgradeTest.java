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

/** A share of 1.11.0, before info pages, with a run in the middle of a question. */
class ShareUpgradeTest extends PostgresTest {

	private static final String SHARE = "00000000-0000-0000-0000-000000000002";
	private static final String TOKEN = "b".repeat(43);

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
					VALUES ('%s', '00000000-0000-0000-0000-000000000001', false, 1, 'Old', '[%s,%s]', true, 1,
						now())""".formatted(SHARE, question, question));
			statement.execute("""
					INSERT INTO share_run (share_id, number, token, nickname, nickname_key, removed, question, state,
						step, since, opened_at, draft, scores, points, used_at)
					VALUES ('%s', 1, '%s', 'Bo', 'bo', false, 1, 'QUESTION_OPEN', 1, now(), now(),
						'{"k1":"Os"}', '[]', 0, now())""".formatted(SHARE, TOKEN));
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

	private HttpResponse<String> send(String method, String path, String body) {
		return browser().send(method, "/api/shares/" + SHARE + path, body, "Game-Token", TOKEN);
	}

	private JsonNode state() {
		return json(send("GET", "/run", null), 200);
	}

	private void done(String path, String body) {
		var response = send("POST", path, body);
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
}
