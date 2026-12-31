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

/** A pairing question from the editor to the history, over the API (ADR 0019). */
class PairingTest extends AccountTest {

	/** The dragged items are stored in the order of the targets, and their ids sort in another. */
	private static final String DESIGN = """
			{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"Capitals?"}]}],
			  [{"id":"l","blocks":[{"id":"q7","block":"text","text":"Norway"},{"id":"b2","block":"text","text":"Sweden"},
			      {"id":"m5","block":"text","text":"Denmark"}]},
			   {"id":"r","blocks":[{"id":"z9","block":"text","text":"Oslo"},{"id":"a1","block":"text","text":"Stockholm"},
			      {"id":"k4","block":"text","text":"Copenhagen"}]}]],
			 "asks":[{"id":"k1","do":"drag","blocks":["z9","a1","k4"],"to":["q7","b2","m5"],
			   "right":{"z9":"q7","a1":"b2","k4":"m5"}}]}""";
	private static final String RIGHT = "{\"z9\":\"q7\",\"a1\":\"b2\",\"k4\":\"m5\"}";
	private static final String WRONG = "{\"z9\":\"q7\",\"a1\":\"m5\",\"k4\":\"b2\"}";

	private static String question() {
		return """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":333,"design":%s}"""
				.formatted(UUID.randomUUID(), DESIGN);
	}

	private Browser loggedIn(String name) {
		var browser = browser();
		browser.logIn(name);
		return browser;
	}

	private static HttpResponse<String> answer(Browser browser, Player.Hosted game, String token, String pairs) {
		if (browser.cookie("XSRF-TOKEN") == null) {
			browser.get("/api/account");
		}
		return browser.send("POST", "/api/games/" + game.pin() + "/answers",
				"{\"questionNumber\":1,\"answer\":{\"k1\":%s}}".formatted(pairs), "Game-Token", token,
				"X-XSRF-TOKEN", browser.cookie("XSRF-TOKEN"));
	}

	private JsonNode state(String token) throws Exception {
		try (var live = LiveClient.subscribed(port(), token)) {
			return live.state();
		}
	}

	/** Neither the pairs nor how many had them, and nothing of how they are stored. */
	private static void assertTellsNoPairs(JsonNode state) {
		assertThat(state.path("state").asString()).isEqualTo("QUESTION_OPEN");
		assertThat(state.has("solution")).isFalse();
		assertThat(state.toString()).doesNotContain("counts", "\"right\"");
		var dragged = state.at("/question/design/rows/1/1/blocks").valueStream()
				.map(item -> item.path("id").asString())
				.toList();
		assertThat(dragged).containsExactlyInAnyOrder("z9", "a1", "k4");
	}

	@Test
	void theGameGivesPointsAndSavesTheHistory() throws Exception {
		var owner = loggedIn("host");
		String quiz = json(owner.change("POST", "/api/quizzes", "{\"title\":\"Capitals\"}"), 201).path("id")
				.asString();
		json(owner.change("POST", "/api/quizzes/" + quiz + "/questions?version=1", question()), 201);

		var game = host(owner, quiz);
		var bo = loggedIn("bo");
		var cy = loggedIn("cy");
		String boToken = join(bo, game, "Bo");
		String cyToken = join(cy, game, "Cy");
		game.advance("LOBBY", 0);
		assertTellsNoPairs(state(boToken));
		assertTellsNoPairs(state(game.token()));

		assertThat(answer(bo, game, boToken, RIGHT).statusCode()).isEqualTo(204);
		// A retry in another order of the keys, and then another answer.
		assertThat(answer(bo, game, boToken, "{\"k4\":\"m5\",\"a1\":\"b2\",\"z9\":\"q7\"}").statusCode())
				.isEqualTo(204);
		assertProblem(answer(bo, game, boToken, WRONG), 409, "Conflict", "already_answered");

		var mine = state(boToken);
		assertTellsNoPairs(mine);
		assertThat(mine.at("/answer/k1/a1").asString()).isEqualTo("b2");
		assertTellsNoPairs(state(cyToken));
		assertThat(state(game.token()).at("/answers/received").asInt()).isOne();

		assertThat(answer(cy, game, cyToken, WRONG).statusCode()).isEqualTo(204);
		var closed = state(game.token());
		assertThat(closed.path("state").asString()).isEqualTo("QUESTION_CLOSED");
		assertThat(closed.at("/solution/k1/k4").asString()).isEqualTo("m5");
		// Three parts of 333 points each.
		assertThat(state(boToken).at("/result/points").asInt()).isEqualTo(999);
		assertThat(state(cyToken).at("/result/points").asInt()).isEqualTo(333);

		game.finish();
		Instant until = Instant.now().plus(Duration.ofSeconds(15));
		while (jdbc.sql("SELECT count(*) FROM game").query(Integer.class).single() == 0) {
			assertThat(Instant.now()).as("saved in time").isBefore(until);
			Thread.sleep(20);
		}
		var lost = history(cy);
		assertThat(lost.at("/design/asks/0/do").asString()).isEqualTo("drag");
		assertThat(lost.at("/solution/k1/a1").asString()).isEqualTo("b2");
		assertThat(lost.at("/answer/k1/a1").asString()).isEqualTo("m5");
		assertThat(lost.path("points").asInt()).isEqualTo(333);
		assertThat(history(bo).path("points").asInt()).isEqualTo(999);
	}

	private static JsonNode history(Browser browser) {
		String id = json(browser.get("/api/results/played"), 200).at("/games/0/gameId").asString();
		return json(browser.get("/api/results/played/" + id), 200).at("/questions/0");
	}
}
