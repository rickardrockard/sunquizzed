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

	private static final String TYPE = "3e9a6b12-8d45-4c7f-9a21-5f0b7c3e8d64";

	/** The right list is sent in the order of the left, and the ids sort in another. */
	private static final String INPUT = """
			{"left":[{"id":"q7","text":"Norway"},{"id":"b2","text":"Sweden"},{"id":"m5","text":"Denmark"}],
			 "right":[{"id":"z9","text":"Oslo"},{"id":"a1","text":"Stockholm"},{"id":"k4","text":"Copenhagen"}]}""";
	private static final String SCORING = "{\"pairs\":{\"q7\":\"z9\",\"b2\":\"a1\",\"m5\":\"k4\"}}";
	private static final String RIGHT = "{\"q7\":\"z9\",\"b2\":\"a1\",\"m5\":\"k4\"}";
	private static final String WRONG = "{\"q7\":\"z9\",\"b2\":\"k4\",\"m5\":\"a1\"}";

	private static String question(String typeId) {
		return """
				{"id":"%s","typeId":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":1000,
				 "content":[{"text":"Capitals?"}],"input":%s,"scoring":%s}"""
				.formatted(UUID.randomUUID(), typeId, INPUT, SCORING);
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
				"{\"questionNumber\":1,\"answer\":{\"pairs\":%s}}".formatted(pairs), "Game-Token", token,
				"X-XSRF-TOKEN", browser.cookie("XSRF-TOKEN"));
	}

	private JsonNode state(String token) throws Exception {
		try (var live = LiveClient.subscribed(port(), token)) {
			return live.state();
		}
	}

	/** Neither the pairs nor how many had them: only the lists, {@code right} by its ids. */
	private static void assertTellsNoPairs(JsonNode state) {
		assertThat(state.path("state").asString()).isEqualTo("QUESTION_OPEN");
		assertThat(state.has("solution")).isFalse();
		assertThat(state.toString()).doesNotContain("counts", "pair-match", "\"scoring\"");
		assertThat(state.at("/question/input/right").valueStream().map(item -> item.path("id").asString()))
				.containsExactly("a1", "k4", "z9");
		assertThat(state.at("/question/input").propertyNames()).containsExactlyInAnyOrder("block", "left", "right");
	}

	@Test
	void theGameGivesPointsAndSavesTheHistory() throws Exception {
		var owner = loggedIn("host");
		String quiz = json(owner.change("POST", "/api/quizzes", "{\"title\":\"Capitals\"}"), 201).path("id")
				.asString();
		JsonNode saved = json(owner.change("POST", "/api/quizzes/" + quiz + "/questions?version=1", question(TYPE)),
				201);
		assertThat(saved.toString()).contains("Stockholm");
		var stored = json(owner.get("/api/quizzes/" + quiz), 200).at("/questions/0");
		assertThat(stored.at("/input/right").valueStream().map(item -> item.path("id").asString()))
				.containsExactly("a1", "k4", "z9");

		var game = host(owner, quiz);
		var bo = loggedIn("bo");
		var cy = loggedIn("cy");
		String boToken = join(bo, game, "Bo");
		String cyToken = join(cy, game, "Cy");
		game.advance("LOBBY", 0);
		assertTellsNoPairs(state(boToken));
		assertTellsNoPairs(state(game.token()));

		var faults = json(answer(bo, game, boToken, "{\"q7\":\"z9\"}"), 400);
		assertThat(faults.at("/errors/0/pointer").asString()).isEqualTo("/answer/pairs");
		assertProblem(answer(bo, game, boToken, "{\"q7\":1}"), 400, "Bad Request", "malformed_request");
		assertThat(answer(bo, game, boToken, RIGHT).statusCode()).isEqualTo(204);
		// A retry in another order of the keys, and then another answer.
		assertThat(answer(bo, game, boToken, "{\"m5\":\"k4\",\"b2\":\"a1\",\"q7\":\"z9\"}").statusCode())
				.isEqualTo(204);
		assertProblem(answer(bo, game, boToken, WRONG), 409, "Conflict", "already_answered");

		var mine = state(boToken);
		assertTellsNoPairs(mine);
		assertThat(mine.at("/answer/pairs/b2").asString()).isEqualTo("a1");
		assertTellsNoPairs(state(cyToken));
		assertThat(state(game.token()).at("/answers/received").asInt()).isOne();

		assertThat(answer(cy, game, cyToken, WRONG).statusCode()).isEqualTo(204);
		var closed = state(game.token());
		assertThat(closed.path("state").asString()).isEqualTo("QUESTION_CLOSED");
		assertThat(closed.at("/solution/pairs/m5").asString()).isEqualTo("k4");
		assertThat(closed.at("/answers/counts").toString()).isEqualTo("{\"q7\":2,\"b2\":1,\"m5\":1}");
		assertThat(state(boToken).at("/result/points").asInt()).isEqualTo(1000);
		assertThat(state(cyToken).at("/result/points").asInt()).isZero();

		game.finish();
		Instant until = Instant.now().plus(Duration.ofSeconds(15));
		while (jdbc.sql("SELECT count(*) FROM game").query(Integer.class).single() == 0) {
			assertThat(Instant.now()).as("saved in time").isBefore(until);
			Thread.sleep(20);
		}
		var lost = history(cy);
		assertThat(lost.at("/input/block").asString()).isEqualTo("pairing");
		assertThat(lost.at("/solution/pairs/b2").asString()).isEqualTo("a1");
		assertThat(lost.at("/answer/pairs/b2").asString()).isEqualTo("k4");
		assertThat(lost.path("share").asDouble()).isZero();
		assertThat(lost.path("points").asInt()).isZero();
		assertThat(history(bo).path("points").asInt()).isEqualTo(1000);
	}

	@Test
	void aHostMakesATypeWithPairing() {
		// Types outlive the tests; this one is made only here.
		var owner = loggedIn("host");
		var same = json(owner.change("POST", "/api/question-types", """
				{"name":"Mine","content":[{"block":"text"}],"input":{"block":"pairing"}}"""), 200);
		assertThat(same.path("id").asString()).isEqualTo(TYPE);
		var made = json(owner.change("POST", "/api/question-types", """
				{"name":"Two pictures","content":[{"block":"text"},{"block":"media"},{"block":"media"}],
				 "input":{"block":"pairing"}}"""), 201);
		assertThat(made.at("/scoring/block").asString()).isEqualTo("pair-match");
	}

	private static JsonNode history(Browser browser) {
		String id = json(browser.get("/api/results/played"), 200).at("/games/0/gameId").asString();
		return json(browser.get("/api/results/played/" + id), 200).at("/questions/0");
	}
}
