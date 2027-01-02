package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.json;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import sunquizzed.flag.Flags;
import sunquizzed.game.LiveClient;
import tools.jackson.databind.JsonNode;

/** Flags in questions over the API, see "Flags" in docs/contracts/studio.md (ADR 0037). */
class FlagApiTest extends AccountTest {

	@Autowired
	private Flags flags;

	private Browser anna;

	@BeforeEach
	void logIn() {
		pass(Duration.ofDays(6));
		anna = loggedIn("anna");
	}

	@AfterEach
	void removeShares() {
		jdbc.sql("DELETE FROM share").update();
	}

	private Browser loggedIn(String name) {
		var browser = browser();
		browser.logIn(name + "-" + UUID.randomUUID());
		return browser;
	}

	private String file(String country) {
		return flags.all().stream().filter(flag -> flag.country().equals(country)).findFirst().orElseThrow().file();
	}

	/** Norway's flag to look at, and those of Switzerland and Nepal to click. */
	private String design() {
		return """
				{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"media","file":"%s"}]}],
				  [{"id":"a2","blocks":[{"id":"f1","block":"media","file":"%s"},{"id":"f2","block":"media","file":"%s"}]}]],
				 "asks":[{"id":"k1","do":"click","blocks":["f1","f2"],"pick":"one","right":["f1"]}]}"""
				.formatted(file("NO"), file("CH"), file("NP"));
	}

	private static String question(String design) {
		return """
				{"id":"%s","timing":"limit","timeLimitSeconds":60,"readingTimeSeconds":3,"maxPoints":1000,
				 "design":%s}""".formatted(UUID.randomUUID(), design);
	}

	private static String quiz(Browser browser) {
		return json(browser.change("POST", "/api/quizzes", "{\"title\":\"Flags\"}"), 201).path("id").asString();
	}

	private static HttpResponse<String> add(Browser browser, String quiz, int version, String design) {
		return browser.change("POST", "/api/quizzes/" + quiz + "/questions?version=" + version, question(design));
	}

	private static void done(HttpResponse<String> response) {
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	/** Nothing of which country any of the three flags is. */
	private static void assertUntold(String body) {
		assertThat(body).doesNotContain("country", "\"NO\"", "\"CH\"", "\"NP\"");
	}

	private static void assertTold(JsonNode design) {
		assertThat(design.at("/rows/0/0/blocks/0/country").asString()).isEqualTo("NO");
		assertThat(design.at("/rows/1/0/blocks/0/country").asString()).isEqualTo("CH");
		assertThat(design.at("/rows/1/0/blocks/1/country").asString()).isEqualTo("NP");
	}

	private static void assertHidden(JsonNode design) {
		for (int i = 0; i < 2; i++) {
			var block = design.at("/rows/1/0/blocks/" + i);
			assertThat(block.toString()).isEqualTo(
					"{\"id\":\"f%d\",\"block\":\"media\",\"width\":3,\"height\":2,\"hidden\":true}".formatted(i + 1));
		}
	}

	@Test
	void theFlagsAreListedByFileWithTheirCountries() {
		var listed = json(anna.get("/api/flags"), 200).path("flags");

		assertThat(listed).hasSize(197);
		assertThat(listed.valueStream().map(flag -> flag.path("file").asString()).toList()).isSorted()
				.doesNotHaveDuplicates()
				.allMatch(name -> name.endsWith(".webp"));
		assertThat(listed.get(0).propertyNames()).containsExactly("country", "file", "width", "height");
		assertThat(browser().get("/api/flags").statusCode()).isEqualTo(401);
	}

	@Test
	void anyoneSavesAFlagWhichIsNobodysFileAndGoesWithQuizShareAndAccount() {
		String quiz = quiz(anna);
		var saved = json(add(anna, quiz, 1, design()), 201).at("/questions/0/design");
		assertThat(saved.at("/rows/0/0/blocks/0/kind").asString()).isEqualTo("flag");
		assertThat(saved.at("/rows/0/0/blocks/0/width").asInt()).isPositive();
		assertThat(saved.at("/rows/1/0/blocks/1/height").asInt()).isPositive();
		assertThat(saved.toString()).doesNotContain("country");

		// A copy, by another, of what was stored; and a change of it.
		var bo = loggedIn("bo");
		String other = quiz(bo);
		var copy = json(add(bo, other, 1, saved.toString()), 201);
		assertThat(copy.at("/questions/0/design")).isEqualTo(saved);
		json(bo.change("PUT", "/api/quizzes/" + other + "/questions/" + copy.at("/questions/0/id").asString()
				+ "?version=2", question(design())), 200);

		var unknown = json(add(anna, quiz, 2,
				design().replace(file("NO"), "00000000-0000-0000-0000-000000000000.webp")), 400);
		assertThat(unknown.at("/errors/0/pointer").asString()).isEqualTo("/design/rows/0/0/blocks/0/file");
		assertThat(unknown.at("/errors/0/code").asString()).isEqualTo("unknown");
		var told = json(add(anna, quiz, 2,
				design().replaceFirst("\"block\":\"media\"", "\"block\":\"media\",\"country\":\"NO\"")), 400);
		assertThat(told.at("/errors/0/pointer").asString()).isEqualTo("/design/rows/0/0/blocks/0/country");
		assertThat(told.at("/errors/0/code").asString()).isEqualTo("unknown");

		assertThat(jdbc.sql("SELECT count(*) FROM media_use").query(Integer.class).single()).isZero();
		assertThat(json(anna.get("/api/media"), 200).path("files")).isEmpty();

		json(anna.change("POST", "/api/shares", "{\"quizId\":\"%s\"}".formatted(quiz)), 201);
		String share = json(anna.change("POST", "/api/shares", "{\"quizId\":\"%s\"}".formatted(quiz)), 201)
				.path("id").asString();
		done(anna.change("DELETE", "/api/shares/" + share, null));
		done(anna.change("DELETE", "/api/quizzes/" + quiz + "?version=2", null));
		done(bo.change("DELETE", "/api/account", null));
		done(anna.change("DELETE", "/api/account", null));
	}

	@Test
	void aLiveGameNamesTheCountriesOnlyOnceTheQuestionIsClosedAndSoDoesItsHistory() throws Exception {
		String quiz = quiz(anna);
		json(add(anna, quiz, 1, design()), 201);
		var game = host(anna, quiz);
		var bo = loggedIn("bo");
		String token = join(bo, game, "Bo");

		try (var host = LiveClient.subscribed(port(), game.token());
				var player = LiveClient.subscribed(port(), token)) {
			game.advance("LOBBY", 0);
			for (var client : List.of(host, player)) {
				var reading = client.stateWhere(state -> state.path("state").asString().equals("QUESTION_READING"));
				assertUntold(reading.toString());
				assertHidden(reading.at("/question/design"));
			}
			pass(Duration.ofSeconds(3));
			for (var client : List.of(host, player)) {
				var open = client.stateWhere(state -> state.path("state").asString().equals("QUESTION_OPEN"));
				assertUntold(open.toString());
				assertThat(open.at("/question/design/rows/1/0/blocks/0/file").asString()).isEqualTo(file("CH"));
			}
			Player.answer(bo, game, token, 1, "f1");
			for (var client : List.of(host, player)) {
				var closed = client.stateWhere(state -> state.path("state").asString().equals("QUESTION_CLOSED"));
				assertTold(closed.at("/question/design"));
			}
		}
		game.finish();

		var played = json(bo.get("/api/results/played/"
				+ await(bo, "/api/results/played").at("/games/0/gameId").asString()), 200);
		assertTold(played.at("/questions/0/design"));
		var hosted = json(anna.get("/api/results/hosted/"
				+ await(anna, "/api/results/hosted").at("/games/0/gameId").asString()), 200);
		assertTold(hosted.at("/questions/0/design"));
	}

	/** A finished game is saved on its way. */
	private static JsonNode await(Browser browser, String path) throws InterruptedException {
		long until = System.nanoTime() + Duration.ofSeconds(10).toNanos();
		while (true) {
			var listed = json(browser.get(path), 200);
			if (!listed.path("games").isEmpty() || System.nanoTime() > until) {
				return listed;
			}
			Thread.sleep(20);
		}
	}

	@Test
	void aSharedRunNamesTheCountriesOnlyOnceTheQuestionIsClosed() {
		String quiz = quiz(anna);
		json(add(anna, quiz, 1, design()), 201);
		var shared = anna.change("POST", "/api/shares", "{\"quizId\":\"%s\"}".formatted(quiz));
		String share = json(shared, 201).path("id").asString();
		assertUntold(shared.body());
		var started = browser().change("POST", "/api/shares/" + share + "/runs",
				"{\"joinId\":\"%s\",\"nickname\":\"Bo\",\"asAccount\":false}".formatted(UUID.randomUUID()));
		String token = json(started, 201).path("token").asString();
		var seen = new ArrayList<String>();

		var reading = browser().send("GET", "/api/shares/" + share + "/run", null, "Game-Token", token);
		assertHidden(json(reading, 200).at("/question/design"));
		seen.add(reading.body());
		pass(Duration.ofSeconds(3));
		var open = browser().send("GET", "/api/shares/" + share + "/run", null, "Game-Token", token);
		assertThat(json(open, 200).path("state").asString()).isEqualTo("QUESTION_OPEN");
		seen.add(open.body());
		seen.add(browser().get("/api/shares/" + share + "/board").body());
		seen.forEach(FlagApiTest::assertUntold);

		done(browser().send("POST", "/api/shares/" + share + "/run/answers",
				"{\"questionNumber\":1,\"answer\":{\"k1\":[\"f2\"]}}", "Game-Token", token));
		var closed = json(browser().send("GET", "/api/shares/" + share + "/run", null, "Game-Token", token), 200);
		assertThat(closed.path("state").asString()).isEqualTo("QUESTION_CLOSED");
		assertTold(closed.at("/question/design"));
	}

	@Test
	void practiceNamesTheCountriesOnlyWhenItChecks() {
		String quiz = quiz(anna);
		json(add(anna, quiz, 1, design()), 201);

		var whole = anna.get("/api/practice?quizId=" + quiz);
		int version = json(whole, 200).path("version").asInt();
		var one = anna.get("/api/practice/question?quizId=" + quiz + "&version=" + version + "&number=1");
		assertUntold(whole.body());
		assertUntold(one.body());
		assertThat(json(one, 200).at("/design/rows/1/0/blocks/0/file").asString()).isEqualTo(file("CH"));

		var checked = json(anna.change("POST", "/api/practice/check",
				"{\"quizId\":\"%s\",\"version\":%d,\"number\":1,\"answer\":{\"k1\":[\"f2\"]}}"
						.formatted(quiz, version)), 200);
		assertTold(checked.path("design"));
	}
}
