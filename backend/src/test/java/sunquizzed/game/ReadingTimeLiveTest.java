package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import tools.jackson.databind.JsonNode;

/** A "pick one" question with a reading time, over REST, a real WebSocket and PostgreSQL. */
@Testcontainers
class ReadingTimeLiveTest extends LiveTest {


	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void settings(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	private OpenGame openPickOneGame() throws Exception {
		return openPickOneGame("speed");
	}

	/** The question follows the quiz's timing. */
	private OpenGame openPickOneGame(String quizTiming) throws Exception {
		String quiz = json(call("POST", "/api/quizzes", null, "{\"title\":\"Huvudstäder\"}")).path("id").asString();
		var timed = call("PATCH", "/api/quizzes/" + quiz + "?version=1", null,
				"{\"timing\":\"%s\"}".formatted(quizTiming));
		assertThat(timed.statusCode()).as(timed.body()).isEqualTo(200);
		var added = call("POST", "/api/quizzes/" + quiz + "/questions?version=" + json(timed).path("version").asInt(), null, """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1000,
				 "design":{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"Capital of Norway?"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"Oslo"},
				    {"id":"b","block":"text","text":"Bergen"}]}]],
				  "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"one","right":["a"]}]}}""".formatted(UUID.randomUUID()));
		assertThat(added.statusCode()).as(added.body()).isEqualTo(201);
		var game = json(create(quiz));
		return new OpenGame(game.path("pin").asString(), game.path("token").asString());
	}

	private HttpResponse<String> advance(OpenGame game, String state, int questionNumber) throws Exception {
		return call("POST", "/api/games/" + game.pin() + "/advance", game.host(),
				"{\"state\":\"%s\",\"questionNumber\":%d}".formatted(state, questionNumber));
	}

	private HttpResponse<String> answer(OpenGame game, Joiner player, String selected) throws Exception {
		return call("POST", "/api/games/" + game.pin() + "/answers", player.token(),
				"{\"questionNumber\":1,\"answer\":{\"k1\":" + selected + "}}");
	}

	private static JsonNode await(LiveClient client, String state) {
		return client.stateWhere(s -> s.path("state").asString().equals(state));
	}

	@Test
	void aQuizWithoutTimeLimitsShowsTheOptionsAtOnce() throws Exception {
		OpenGame game = openPickOneGame("none");
		Joiner bo = joined(game, "Bo");
		LiveClient screen = subscribed(bo.token());

		assertThat(advance(game, "LOBBY", 0).statusCode()).isEqualTo(204);

		// The clock stands still, so no reading can have ended.
		JsonNode open = await(screen, "QUESTION_OPEN");
		assertThat(open.at("/question/design/rows/1/0/blocks")).hasSize(2);
		assertThat(open.path("question").has("readingTimeMillis")).isFalse();
		assertThat(answer(game, bo, "[\"a\"]").statusCode()).isEqualTo(204);
	}

	@Test
	void theOptionsAreSentOnlyAfterTheReadingAndOnlyOneCanBePicked() throws Exception {
		OpenGame game = openPickOneGame();
		Joiner bo = joined(game, "Bo");
		joined(game, "Cy");
		LiveClient host = subscribed(game.host());
		LiveClient screen = subscribed(bo.token());

		assertThat(advance(game, "LOBBY", 0).statusCode()).isEqualTo(204);

		for (LiveClient client : new LiveClient[] { host, screen, subscribed(bo.token()) }) {
			JsonNode reading = await(client, "QUESTION_READING");
			assertThat(reading.at("/question/design/rows/0/0/blocks/0/text").asString()).isEqualTo("Capital of Norway?");
			assertThat(reading.at("/question/readingTimeMillis").asInt()).isEqualTo(3000);
			assertThat(reading.at("/question/readingTimeLeftMillis").asInt()).isEqualTo(3000);
			assertThat(reading.at("/question/design/rows/1/0/blocks/0/hidden").asBoolean()).isTrue();
			assertThat(reading.path("question").has("timeLeftMillis")).isFalse();
			assertThat(reading.toString()).doesNotContain("Oslo", "right", "solution");
		}
		assertProblem(answer(game, bo, "[\"a\"]"), 409, "Conflict", "question_closed");
		assertProblem(advance(game, "QUESTION_READING", 1), 409, "Conflict", "game_moved_on");

		// The background ticker sees the new time by itself.
		clock.advance(Duration.ofSeconds(3));

		JsonNode open = await(screen, "QUESTION_OPEN");
		assertThat(open.at("/question/design/rows/1/0/blocks")).hasSize(2);
		assertThat(open.at("/question/design/asks/0/pick").asString()).isEqualTo("one");
		assertThat(open.at("/question/timeLeftMillis").asInt()).isEqualTo(20_000);
		assertThat(open.path("question").has("readingTimeLeftMillis")).isFalse();
			assertThat(open.path("question").has("readingTimeMillis")).isFalse();

		assertProblem(answer(game, bo, "[\"a\",\"b\"]"), 400, """
				{"status":400,"title":"Bad Request","code":"validation_failed",
				 "errors":[{"pointer":"/answer/k1","code":"too_many","params":{"max":1}}]}""");
		assertThat(answer(game, bo, "[\"a\"]").statusCode()).isEqualTo(204);
	}
}
