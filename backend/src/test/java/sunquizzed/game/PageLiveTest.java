package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.flag.Flags;
import tools.jackson.databind.JsonNode;

/** Info pages from the quiz as it is stored to what is sent over a WebSocket. */
@Testcontainers
class PageLiveTest extends LiveTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	@Autowired
	private Flags flags;

	private HttpResponse<String> advance(OpenGame game, String body) throws Exception {
		return call("POST", "/api/games/" + game.pin() + "/advance", game.host(), body);
	}

	private void advanced(OpenGame game, String body) throws Exception {
		var response = advance(game, body);
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	private static JsonNode await(LiveClient client, String state) {
		return client.stateWhere(s -> s.path("state").asString().equals(state));
	}

	@Test
	void aPageBeforeAQuestionIsShownWithoutWhatTheQuestionMayAskFor() throws Exception {
		Flags.Flag flag = flags.all().getFirst();
		String quiz = quiz(1);
		String question = json(call("GET", "/api/quizzes/" + quiz, null, null)).at("/questions/0/id").asString();
		var added = call("POST", "/api/quizzes/" + quiz + "/questions?version=2&before=" + question, null, """
				{"id":"%s","design":{"rows":[[{"id":"a1","blocks":[{"id":"t","block":"text","text":"Part 2"},
				  {"id":"g","block":"media","file":"%s"},
				  {"id":"m","block":"map","view":{"west":-25,"south":34,"east":45,"north":71},"layers":["borders"],
				   "marks":[{"lat":59,"lon":18,"name":"Secretville"}]}]}]],"asks":[]}}"""
				.formatted(UUID.randomUUID(), flag.file()));
		assertThat(added.statusCode()).as(added.body()).isEqualTo(201);
		var created = create(quiz);
		var game = new OpenGame(json(created).path("pin").asString(), json(created).path("token").asString());
		Joiner anna = joined(game, "Anna");
		var host = subscribed(game.host());
		var player = subscribed(anna.token());
		assertThat(await(host, "LOBBY").path("nextPage").asBoolean()).isTrue();

		advanced(game, "{\"state\":\"LOBBY\",\"questionNumber\":0}");

		for (var client : List.of(host, player)) {
			JsonNode state = await(client, "PAGE");
			assertThat(state.path("questionNumber").asInt()).isZero();
			assertThat(state.path("questionCount").asInt()).isOne();
			assertThat(state.at("/page/number").asInt()).isOne();
			assertThat(state.at("/page/count").asInt()).isOne();
			assertThat(state.at("/page/playback").asString()).isEqualTo("host");
			assertThat(state.at("/page/design/rows/0/0/blocks/0/text").asString()).isEqualTo("Part 2");
			assertThat(state.at("/page/design/rows/0/0/blocks/1/file").asString()).isEqualTo(flag.file());
			assertThat(state.toString()).doesNotContain("Secretville", "\"country\"");
			assertThat(state.propertyNames()).doesNotContain("nextPage", "question", "solution", "playing", "answer",
					"draft", "fromDraft", "result", "answers", "leaderboard");
		}
		assertProblem(advance(game, "{\"state\":\"PAGE\",\"questionNumber\":0}"), 400, """
				{"status":400,"title":"Bad Request","code":"validation_failed",
				 "errors":[{"pointer":"/page","code":"required"}]}""");
		assertProblem(advance(game, "{\"state\":\"PAGE\",\"questionNumber\":0,\"page\":\"x\"}"), 400, "Bad Request",
				"malformed_request");
		assertProblem(advance(game, "{\"state\":\"PAGE\",\"questionNumber\":0,\"page\":2}"), 409, "Conflict",
				"game_moved_on");
		var answer = call("POST", "/api/games/" + game.pin() + "/answers", anna.token(),
				"{\"questionNumber\":1,\"answer\":{\"k1\":[\"a\"]}}");
		assertProblem(answer, 409, "Conflict", "question_closed");
		advanced(game, "{\"state\":\"PAGE\",\"questionNumber\":0,\"page\":1}");
		assertProblem(advance(game, "{\"state\":\"PAGE\",\"questionNumber\":0,\"page\":1}"), 409, "Conflict",
				"game_moved_on");

		JsonNode open = await(player, "QUESTION_OPEN");
		assertThat(open.path("questionNumber").asInt()).isOne();
		assertThat(open.propertyNames()).doesNotContain("page", "nextPage");
	}
}
