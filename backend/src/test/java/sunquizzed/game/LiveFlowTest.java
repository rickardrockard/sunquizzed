package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.function.IntFunction;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import tools.jackson.databind.JsonNode;

/** A game being played over REST and a real WebSocket, with a real PostgreSQL. */
@Testcontainers
class LiveFlowTest extends LiveTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	private static final HttpClient HTTP = HttpClient.newHttpClient();

	@Autowired
	private GameStore store;

	private HttpResponse<String> advance(OpenGame game, String state, int questionNumber) throws Exception {
		return call("POST", "/api/games/" + game.pin() + "/advance", game.host(),
				"{\"state\":\"%s\",\"questionNumber\":%d}".formatted(state, questionNumber));
	}

	private void advanced(OpenGame game, String state, int questionNumber) throws Exception {
		var response = advance(game, state, questionNumber);
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	private HttpResponse<String> answer(OpenGame game, String token, String body) throws Exception {
		return call("POST", "/api/games/" + game.pin() + "/answers", token, body);
	}

	private static String selected(int questionNumber, String option) {
		return "{\"questionNumber\":%d,\"answer\":{\"selected\":[\"%s\"]}}".formatted(questionNumber, option);
	}

	/** Sends one answer per player, without waiting for any response before the next is sent. */
	private List<HttpResponse<String>> atOnce(OpenGame game, List<Joiner> players, IntFunction<String> body) {
		return IntStream.range(0, players.size())
				.mapToObj(i -> HTTP.sendAsync(
						request("POST", "/api/games/" + game.pin() + "/answers", body.apply(i))
								.header("Game-Token", players.get(i).token())
								.build(),
						HttpResponse.BodyHandlers.ofString()))
				.toList()
				.stream()
				.map(CompletableFuture::join)
				.toList();
	}

	private static JsonNode await(LiveClient client, String state, int questionNumber) {
		return client.stateWhere(s -> s.path("state").asString().equals(state)
				&& s.path("questionNumber").asInt() == questionNumber);
	}

	@Test
	void aWholeGameWithAHundredPlayersWhoAnswerAtTheSameInstant() throws Exception {
		OpenGame game = openGame();
		LiveClient host = subscribed(game.host());
		List<Joiner> players = IntStream.range(0, 100).mapToObj(i -> {
			try {
				return joined(game, "p" + i);
			}
			catch (Exception exception) {
				throw new IllegalStateException(exception);
			}
		}).toList();
		List<LiveClient> screens = players.stream().map(player -> subscribed(player.token())).toList();

		for (int question = 1; question <= 2; question++) {
			advanced(game, question == 1 ? "LOBBY" : "LEADERBOARD", question - 1);
			for (LiveClient screen : screens) {
				JsonNode open = await(screen, "QUESTION_OPEN", question);
				assertThat(open.toString()).doesNotContain("correct", "solution", "counts", "selected", "result");
				assertThat(open.path("playerCount").asInt()).isEqualTo(100);
				assertThat(open.path("playing").asBoolean()).isTrue();
				assertThat(open.at("/question/timeLeftMillis").asInt()).isEqualTo(20_000);
			}

			int number = question;
			// The first 70 pick the correct option.
			IntFunction<String> body = i -> selected(number, i < 70 ? "a" : "b");
			assertThat(atOnce(game, players, body)).extracting(HttpResponse::statusCode).containsOnly(204);

			JsonNode closed = await(host, "QUESTION_CLOSED", question);
			assertThat(closed.path("answers")).isEqualTo(JSON.readTree("""
					{"received":100,"expected":100,"counts":{"a":70,"b":30}}"""));
			for (int i = 0; i < screens.size(); i++) {
				JsonNode mine = await(screens.get(i), "QUESTION_CLOSED", question);
				assertThat(mine.path("result")).isEqualTo(JSON.readTree(
						i < 70 ? "{\"share\":1.0,\"points\":1000,\"maxPoints\":1000}"
								: "{\"share\":0.0,\"points\":0,\"maxPoints\":1000}"));
				assertThat(mine.at("/me/points").asInt()).isEqualTo(i < 70 ? 1000 * number : 0);
				assertThat(mine.at("/solution/correct/0").asString()).isEqualTo("a");
				assertThat(mine.has("answers")).isFalse();
			}
			// Sent again after the closing, as after a lost response; another answer is too late.
			assertThat(atOnce(game, players, body)).extracting(HttpResponse::statusCode).containsOnly(204);
			assertProblem(answer(game, players.getFirst().token(), selected(question, "b")), 409, "Conflict",
					"already_answered");

			if (question == 1) {
				advanced(game, "QUESTION_CLOSED", 1);
				JsonNode board = await(screens.getLast(), "LEADERBOARD", 1);
				assertThat(board.path("leaderboard")).hasSize(100);
				assertThat(board.at("/leaderboard/0"))
						.isEqualTo(JSON.readTree("{\"rank\":1,\"nickname\":\"p0\",\"points\":1000,\"gained\":1000}"));
				assertThat(board.at("/me/rank").asInt()).isEqualTo(71);
			}
		}
		advanced(game, "QUESTION_CLOSED", 2);
		JsonNode end = await(screens.getFirst(), "FINISHED", 2);
		// Everyone, the 70 who were right first and all sharing that place.
		assertThat(end.path("leaderboard")).hasSize(100);
		assertThat(end.path("leaderboard")).extracting(entry -> entry.path("rank").asInt() + " " + entry.path("points").asInt())
				.containsExactlyElementsOf(IntStream.range(0, 100).mapToObj(i -> i < 70 ? "1 2000" : "71 0").toList());
		assertThat(end.has("question")).isFalse();
		assertThat(await(host, "FINISHED", 2).path("leaderboard")).isEqualTo(end.path("leaderboard"));
		assertProblem(advance(game, "FINISHED", 2), 409, "Conflict", "game_moved_on");
	}

	@Test
	void stepsOutOfOrderAndRequestsOfTheWrongRoleAreRefused() throws Exception {
		OpenGame game = openGame();
		assertProblem(advance(game, "LOBBY", 0), 409, "Conflict", "no_players");
		Joiner bo = joined(game, "Bo");
		joined(game, "Cy");
		assertProblem(advance(game, "LEADERBOARD", 0), 409, "Conflict", "game_moved_on");
		String advance = "/api/games/" + game.pin() + "/advance";
		String finish = "/api/games/" + game.pin() + "/finish";

		assertProblem(call("POST", advance, bo.token(), "{\"state\":\"LOBBY\",\"questionNumber\":0}"), 403,
				"Forbidden", "not_allowed");
		assertProblem(call("POST", finish, bo.token(), null), 403, "Forbidden", "not_allowed");
		assertProblem(call("POST", finish, null, null), 404, "Not Found", "game_not_found");
		assertProblem(answer(game, game.host(), selected(1, "a")), 403, "Forbidden", "not_allowed");
		assertProblem(answer(game, null, selected(1, "a")), 404, "Not Found", "game_not_found");
		assertProblem(answer(game, bo.token(), selected(1, "a")), 409, "Conflict", "question_closed");

		for (String body : new String[] { "{\"state\":0,\"questionNumber\":0}",
				"{\"state\":\"lobby\",\"questionNumber\":0}", "{\"state\":\"LOBBY\",\"questionNumber\":\"0\"}",
				"{\"state\":\"LOBBY\",\"questionNumber\":0.0}", "[]", "nonsense" }) {
			assertProblem(call("POST", advance, game.host(), body), 400, "Bad Request", "malformed_request");
		}
		assertProblem(call("POST", advance, game.host(), "{}"), 400, """
				{"status":400,"title":"Bad Request","code":"validation_failed",
				 "errors":[{"pointer":"/state","code":"required"},{"pointer":"/questionNumber","code":"required"}]}""");

		advanced(game, "LOBBY", 0);
		assertProblem(advance(game, "LOBBY", 0), 409, "Conflict", "game_moved_on");
		assertThat(call("POST", finish, game.host(), null).statusCode()).isEqualTo(204);
		assertThat(call("POST", finish, game.host(), null).statusCode()).isEqualTo(204);
		assertProblem(advance(game, "QUESTION_OPEN", 1), 409, "Conflict", "game_moved_on");
	}

	@Test
	void malformedAndInvalidAnswersAreRefused() throws Exception {
		OpenGame game = openGame();
		Joiner bo = joined(game, "Bo");
		joined(game, "Cy");
		advanced(game, "LOBBY", 0);

		for (String body : new String[] { "{\"questionNumber\":1,\"answer\":\"a\"}",
				"{\"questionNumber\":1,\"answer\":[\"a\"]}", "{\"questionNumber\":1,\"answer\":{\"selected\":\"a\"}}",
				"{\"questionNumber\":1,\"answer\":{\"selected\":[1]}}",
				"{\"questionNumber\":1,\"answer\":{\"selected\":[{}]}}", "{\"questionNumber\":\"1\"}",
				"{\"questionNumber\":1.5}", "{\"questionNumber\":99999999999}", "null", "{" }) {
			assertProblem(answer(game, bo.token(), body), 400, "Bad Request", "malformed_request");
		}
		assertProblem(answer(game, bo.token(), "{}"), 400, """
				{"status":400,"title":"Bad Request","code":"validation_failed",
				 "errors":[{"pointer":"/questionNumber","code":"required"},{"pointer":"/answer","code":"required"}]}""");
		assertInvalid(game, bo, "null", "{\"pointer\":\"/answer\",\"code\":\"required\"}");
		assertInvalid(game, bo, "{}", "{\"pointer\":\"/answer/selected\",\"code\":\"required\"}");
		assertInvalid(game, bo, "{\"selected\":[]}",
				"{\"pointer\":\"/answer/selected\",\"code\":\"too_few\",\"params\":{\"min\":1}}");
		assertInvalid(game, bo, "{\"selected\":[\"z\"]}",
				"{\"pointer\":\"/answer/selected/0\",\"code\":\"unknown\"}");
		assertInvalid(game, bo, "{\"selected\":[\"a\",\"a\"]}",
				"{\"pointer\":\"/answer/selected/1\",\"code\":\"duplicate\"}");

		// Nothing was stored, so a valid answer is still taken. After it, an invalid one is just another one.
		assertThat(answer(game, bo.token(), selected(1, "a")).statusCode()).isEqualTo(204);
		assertProblem(answer(game, bo.token(), "{\"questionNumber\":1,\"answer\":{\"selected\":[\"z\"]}}"), 409,
				"Conflict", "already_answered");
		assertProblem(answer(game, bo.token(), "{\"questionNumber\":1}"), 409, "Conflict", "already_answered");
	}

	private void assertInvalid(OpenGame game, Joiner player, String answer, String fault) throws Exception {
		assertProblem(answer(game, player.token(), "{\"questionNumber\":1,\"answer\":" + answer + "}"), 400,
				"{\"status\":400,\"title\":\"Bad Request\",\"code\":\"validation_failed\",\"errors\":[%s]}"
						.formatted(fault));
	}

	@Test
	void aQuestionClosesByTimeWithTheHostGone() throws Exception {
		OpenGame game = openGame();
		Joiner bo = joined(game, "Bo");
		LiveClient host = subscribed(game.host());
		host.state();
		LiveClient screen = subscribed(bo.token());
		screen.state();
		advanced(game, "LOBBY", 0);
		await(screen, "QUESTION_OPEN", 1);
		host.close();

		// The background ticker sees the new time by itself.
		clock.advance(Duration.ofSeconds(21));

		assertThat(await(screen, "QUESTION_CLOSED", 1).path("result"))
				.isEqualTo(JSON.readTree("{\"share\":0.0,\"points\":0,\"maxPoints\":1000}"));
		assertProblem(answer(game, bo.token(), selected(1, "a")), 409, "Conflict", "question_closed");
	}

	@Test
	void theHostLearnsOfAnswersAndJoinsAndRemovalsReachEveryPlayer() throws Exception {
		OpenGame game = openGame();
		LiveClient host = subscribed(game.host());
		host.state();
		Joiner bo = joined(game, "Bo");
		LiveClient screen = subscribed(bo.token());
		assertThat(screen.state().path("playerCount").asInt()).isEqualTo(1);

		Joiner cy = joined(game, "Cy");
		assertThat(screen.state().path("playerCount").asInt()).isEqualTo(2);
		advanced(game, "LOBBY", 0);
		assertThat(answer(game, bo.token(), selected(1, "a")).statusCode()).isEqualTo(204);
		assertThat(screen.stateWhere(s -> s.has("answer")).at("/answer/selected/0").asString()).isEqualTo("a");
		JsonNode told = host.stateWhere(s -> s.at("/answers/received").asInt() == 1);
		assertThat(told.path("answers")).isEqualTo(JSON.readTree("{\"received\":1,\"expected\":2}"));

		String id = player(cy).id.toString();
		assertThat(call("DELETE", "/api/games/" + game.pin() + "/players/" + id, game.host(), null).statusCode())
				.isEqualTo(204);
		// The removed player was the only one left to wait for.
		JsonNode closed = await(screen, "QUESTION_CLOSED", 1);
		assertThat(closed.path("playerCount").asInt()).isEqualTo(1);
		assertThat(closed.at("/result/points").asInt()).isEqualTo(1000);
	}

	private Player player(Joiner joiner) {
		return (Player) store.findByToken(joiner.token()).orElseThrow();
	}
}
