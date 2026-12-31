package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import sunquizzed.game.LiveClient;
import tools.jackson.databind.JsonNode;

/** A free text question from the editor to the history, over the API (ADR 0015). */
class FreeTextTest extends AccountTest {

	private static String question(String accepted) {
		return """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":1000,
				 "design":{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"Capital of Norway?"}]}],
				   [{"id":"x2","blocks":[{"id":"f","block":"field"}]}]],
				  "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":%s}}]}}"""
				.formatted(UUID.randomUUID(), accepted);
	}

	private Browser loggedIn(String name) {
		var browser = browser();
		browser.logIn(name);
		return browser;
	}

	private String quiz(Browser owner) {
		String id = json(owner.change("POST", "/api/quizzes", "{\"title\":\"Capitals\"}"), 201).path("id").asString();
		String path = "/api/quizzes/" + id + "/questions?version=";
		assertThat(json(owner.change("POST", path + 1, question("[\" \"]")), 400)
				.at("/errors/0/pointer")
				.asString()).isEqualTo("/design/asks/0/right/texts/0");
		assertProblem(owner.change("POST", path + 1, question("[5]")), 400, "Bad Request",
				"malformed_request");
		json(owner.change("POST", path + 1, question("[\" Oslo \"]")), 201);
		return id;
	}

	private static HttpResponse<String> send(Browser browser, Player.Hosted game, String what, String token,
			String body) {
		if (browser.cookie("XSRF-TOKEN") == null) {
			browser.get("/api/account");
		}
		return browser.send("POST", "/api/games/" + game.pin() + "/" + what, body, "Game-Token", token,
				"X-XSRF-TOKEN", browser.cookie("XSRF-TOKEN"));
	}

	private static HttpResponse<String> answer(Browser browser, Player.Hosted game, String token, String text) {
		return send(browser, game, "answers", token,
				"{\"questionNumber\":1,\"answer\":{\"k1\":\"%s\"}}".formatted(text));
	}

	private static HttpResponse<String> rule(Player.Hosted game, String token, String body) {
		return send(game.browser(), game, "rulings", token, body);
	}

	private static String ruling(String key, boolean correct) {
		return "{\"questionNumber\":1,\"rulings\":[{\"ask\":\"k1\",\"key\":\"%s\",\"correct\":%s}]}".formatted(key, correct);
	}

	private JsonNode state(String token) throws Exception {
		try (var live = LiveClient.subscribed(port(), token)) {
			return live.state();
		}
	}

	@Test
	void theRulingsAreSentAndCheckedAndSavedWithEachPlayer() throws Exception {
		var owner = loggedIn("host");
		String quiz = quiz(owner);
		assertThat(json(owner.get("/api/quizzes/" + quiz), 200).at("/questions/0/design/asks/0/right/texts/0").asString())
				.isEqualTo(" Oslo ");
		var game = host(owner, quiz);
		var bo = loggedIn("bo");
		var cy = loggedIn("cy");
		String boToken = join(bo, game, "Bo");
		String cyToken = join(cy, game, "Cy");
		game.advance("LOBBY", 0);

		assertThat(answer(bo, game, boToken, "Christiania").statusCode()).isEqualTo(204);
		var open = state(game.token());
		assertThat(open.at("/answers/groups/0/key").asString()).isEqualTo("christiania");
		assertThat(open.at("/answers/groups/0/text").asString()).isEqualTo("Christiania");
		assertThat(open.at("/answers/groups/0/count").asInt()).isOne();
		assertThat(open.at("/answers/groups/0").has("correct")).isFalse();
		assertThat(open.at("/answers").has("counts")).isFalse();
		assertThat(open.at("/question/design/asks/0/do").asString()).isEqualTo("type");

		assertProblem(rule(game, boToken, ruling("christiania", true)), 403, "Forbidden", "not_allowed");
		assertProblem(rule(game, "no-such-token", ruling("christiania", true)), 404, "Not Found", "game_not_found");
		var faults = rule(game, game.token(),
				"{\"rulings\":[null,{\"key\":\" \"},{\"ask\":\"k1\",\"key\":\"a\",\"correct\":true}]}");
		assertThat(json(faults, 400).path("errors").valueStream().map(e -> e.path("pointer").asString()))
				.containsExactly("/questionNumber", "/rulings/0", "/rulings/1/ask", "/rulings/1/key", "/rulings/1/correct");
		for (String body : new String[] { "{\"questionNumber\":1}", "{\"questionNumber\":1,\"rulings\":[]}",
				"{\"questionNumber\":1,\"rulings\":[" + "null,".repeat(200) + "null]}" }) {
			assertThat(json(rule(game, game.token(), body), 400).path("code").asString())
					.isEqualTo("validation_failed");
		}
		assertProblem(rule(game, game.token(),
				"{\"questionNumber\":1,\"rulings\":[{\"ask\":\"k1\",\"key\":\"a\",\"correct\":\"yes\"}]}"), 400, "Bad Request",
				"malformed_request");
		assertProblem(rule(game, game.token(),
				"{\"questionNumber\":2,\"rulings\":[{\"ask\":\"k1\",\"key\":\"a\",\"correct\":true}]}"), 409, "Conflict",
				"game_moved_on");

		assertThat(answer(cy, game, cyToken, "Bergen").statusCode()).isEqualTo(204);
		assertProblem(send(owner, game, "advance", game.token(),
				"{\"state\":\"QUESTION_CLOSED\",\"questionNumber\":1}"), 409, "Conflict", "answers_waiting");
		assertThat(rule(game, game.token(), ruling("christiania", true)).statusCode()).isEqualTo(204);

		var mine = state(boToken);
		assertThat(mine.at("/result/points").asInt()).isEqualTo(1000);
		assertThat(mine.at("/solution/k1/texts").valueStream().map(JsonNode::asString))
				.containsExactly(" Oslo ", "Christiania");

		// The host goes on without ruling on the other.
		game.finish();
		Instant until = Instant.now().plus(Duration.ofSeconds(15));
		while (jdbc.sql("SELECT count(*) FROM game").query(Integer.class).single() == 0) {
			assertThat(Instant.now()).as("saved in time").isBefore(until);
			Thread.sleep(20);
		}

		var ruled = history(bo);
		assertThat(ruled.path("share").asDouble()).isEqualTo(1);
		assertThat(ruled.path("points").asInt()).isEqualTo(1000);
		assertThat(ruled.at("/answer/k1").asString()).isEqualTo("Christiania");
		assertThat(ruled.at("/solution/k1/texts").valueStream().map(JsonNode::asString)).containsExactly(" Oslo ");
		// The host sees what was accepted in the game too, and not what was never judged.
		var hosted = json(owner.get("/api/results/hosted/" + json(owner.get("/api/results/hosted"), 200)
				.at("/games/0/gameId").asString()), 200).at("/questions/0");
		assertThat(hosted.at("/solution/k1/texts").valueStream().map(JsonNode::asString))
				.containsExactly(" Oslo ", "Christiania");
		assertThat(hosted.path("players").asInt()).isOne();
		assertThat(hosted.path("right").asInt()).isOne();

		var waited = history(cy);
		assertThat(waited.at("/answer/k1").asString()).isEqualTo("Bergen");
		assertThat(waited.has("share")).isFalse();
		assertThat(waited.has("points")).isFalse();
	}

	private static JsonNode history(Browser browser) {
		String id = json(browser.get("/api/results/played"), 200).at("/games/0/gameId").asString();
		return json(browser.get("/api/results/played/" + id), 200).at("/questions/0");
	}
}
