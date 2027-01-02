package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.json;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import sunquizzed.flag.Flags;
import sunquizzed.game.LiveClient;
import tools.jackson.databind.JsonNode;

/** The ready-made quizzes of flags, over the API: read, copied, played, shared and practised. */
class FlagQuizApiTest extends AccountTest {

	private static final String OCEANIA = "\"readyId\":\"oceania-flags\",\"language\":\"%s\",\"smallIslands\":%s";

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

	private JsonNode ready(String id, String language, boolean islands) {
		return json(anna.get("/api/ready-quizzes/" + id + "?language=" + language + "&smallIslands=" + islands), 200);
	}

	private static String right(JsonNode question) {
		return question.at("/design/asks/0/right/0").asString();
	}

	/** Every flag block holds a flag with its size, and nothing says which country it is. */
	private void assertFlags(JsonNode quiz) {
		for (JsonNode question : quiz.path("questions")) {
			var block = question.at("/design/rows/1/0/blocks/0");
			var flag = flags.of(block.path("file").asString());
			assertThat(block.path("kind").asString()).isEqualTo("flag");
			assertThat(tuple(block.path("width").asInt(), block.path("height").asInt()))
					.isEqualTo(tuple(flag.width(), flag.height()));
			assertThat(block.has("country")).isFalse();
		}
	}

	@Test
	void theyAreListedLastAndReadInBothLanguagesWithAndWithoutSmallIslands() {
		var sizes = List.of(tuple("africa-flags", "Afrikas flaggor", "Flags of Africa", 54, 49),
				tuple("asia-flags", "Asiens flaggor", "Flags of Asia", 49, 46),
				tuple("europe-flags", "Europas flaggor", "Flags of Europe", 47, 46),
				tuple("north-america-flags", "Nordamerikas flaggor", "Flags of North America", 23, 15),
				tuple("south-america-flags", "Sydamerikas flaggor", "Flags of South America", 12, 12),
				tuple("oceania-flags", "Oceaniens flaggor", "Flags of Oceania", 14, 6));
		var swedish = json(anna.get("/api/ready-quizzes?language=sv"), 200).path("quizzes");
		var english = json(anna.get("/api/ready-quizzes?language=en"), 200).path("quizzes");
		int first = swedish.size() - sizes.size();

		for (int i = 0; i < sizes.size(); i++) {
			var expected = sizes.get(i).toList();
			String id = (String) expected.get(0);
			var listed = swedish.get(first + i);
			int with = (int) expected.get(3);
			int without = (int) expected.get(4);
			assertThat(listed.path("id").asString()).isEqualTo(id);
			assertThat(listed.path("title").asString()).isEqualTo(expected.get(1));
			assertThat(english.get(first + i).path("title").asString()).isEqualTo(expected.get(2));
			assertThat(listed.path("questionCount").asInt()).isEqualTo(with);
			assertThat(listed.path("parts").asInt()).isEqualTo(with);
			assertThat(listed.path("partsWithoutSmallIslands").asInt(with)).isEqualTo(without);
			assertThat(listed.has("partsWithoutSmallIslands")).isEqualTo(without < with);
			for (String language : List.of("sv", "en")) {
				for (boolean islands : new boolean[] { true, false }) {
					var quiz = ready(id, language, islands);
					assertThat(quiz.path("timing").asString()).isEqualTo("speed");
					assertThat(quiz.path("questions")).hasSize(islands ? with : without);
					assertFlags(quiz);
					assertThat(quiz.toString()).doesNotContain("smallIsland");
				}
			}
		}
		// The others are as before.
		assertThat(ready("europe-countries", "sv", true).path("timing").asString()).isEqualTo("limit");
	}

	@Test
	void aCopyIsAnOwnQuizWithItsFlags() {
		for (String language : List.of("sv", "en")) {
			for (boolean islands : new boolean[] { true, false }) {
				var ready = ready("oceania-flags", language, islands);

				var copy = json(anna.change("POST", "/api/quizzes", "{" + OCEANIA.formatted(language, islands) + "}"),
						201);

				var stored = json(anna.get("/api/quizzes/" + copy.path("id").asString()), 200);
				assertThat(stored.path("title").asString()).isEqualTo(ready.path("title").asString());
				assertThat(stored.path("timing").asString()).isEqualTo("speed");
				assertThat(stored.path("questions")).hasSize(islands ? 14 : 6);
				assertThat(stored.path("questions").valueStream().map(question -> question.path("design")).toList())
						.isEqualTo(ready.path("questions").valueStream().map(question -> question.path("design"))
								.toList());
				assertThat(stored.at("/questions/0/maxPoints").asInt()).isEqualTo(1000);
				assertThat(stored.at("/questions/0/timeLimitSeconds").asInt()).isEqualTo(20);
				assertFlags(stored);
				// A flag is nobody's file.
				assertThat(jdbc.sql("SELECT count(*) FROM media_use").query(Integer.class).single()).isZero();
				json(anna.change("POST", "/api/shares",
						"{\"quizId\":\"%s\"}".formatted(copy.path("id").asString())), 201);
				removeShares();
			}
		}
	}

	@Test
	void playedAsItIsFasterScoresMoreAndTheCountryIsToldOnceClosed() throws Exception {
		for (var played : List.of(tuple("sv", true), tuple("en", false))) {
			String language = (String) played.toList().get(0);
			boolean islands = (boolean) played.toList().get(1);
			var ready = ready("oceania-flags", language, islands);
			var created = json(anna.change("POST", "/api/games", "{" + OCEANIA.formatted(language, islands) + "}"), 201);
			var game = new Player.Hosted(anna, created.path("pin").asString(), created.path("token").asString());
			var bo = loggedIn("bo");
			String token = join(bo, game, "Bo");

			try (var player = LiveClient.subscribed(port(), token)) {
				game.advance("LOBBY", 0);
				var reading = player.stateWhere(state -> state.path("state").asString().equals("QUESTION_READING"));
				assertThat(reading.toString()).doesNotContain("\"country\"", "\"right\"", "smallIsland");
				pass(Duration.ofSeconds(3));
				var open = player.stateWhere(state -> state.path("state").asString().equals("QUESTION_OPEN"));
				assertThat(open.toString()).doesNotContain("\"country\"", "\"right\"", "smallIsland");
				assertThat(open.at("/question/design/rows/2/0/blocks")).hasSize(4);

				pass(Duration.ofSeconds(10));
				Player.answer(bo, game, token, 1, right(ready.at("/questions/0")));

				var closed = player.stateWhere(state -> state.path("state").asString().equals("QUESTION_CLOSED"));
				var flag = closed.at("/question/design/rows/1/0/blocks/0");
				assertThat(flag.path("country").asString())
						.isEqualTo(flags.of(flag.path("file").asString()).country());
				// Half of the time is left: half of the bonus.
				assertThat(closed.at("/result/points").asInt()).isEqualTo(750);
			}
			game.finish();
		}
	}

	@Test
	void sharedItIsPlayedWithAndWithoutSmallIslands() {
		for (var shared : List.of(tuple("sv", true, 14), tuple("en", false, 6))) {
			String language = (String) shared.toList().get(0);
			boolean islands = (boolean) shared.toList().get(1);
			var ready = ready("oceania-flags", language, islands);
			String share = json(anna.change("POST", "/api/shares", "{" + OCEANIA.formatted(language, islands) + "}"),
					201).path("id").asString();
			var started = json(browser().change("POST", "/api/shares/" + share + "/runs",
					"{\"joinId\":\"%s\",\"nickname\":\"Bo\",\"asAccount\":false}".formatted(UUID.randomUUID())), 201);
			String token = started.path("token").asString();

			pass(Duration.ofSeconds(3));
			var open = json(browser().send("GET", "/api/shares/" + share + "/run", null, "Game-Token", token), 200);
			assertThat(open.path("state").asString()).isEqualTo("QUESTION_OPEN");
			assertThat(open.path("questionCount").asInt()).isEqualTo((int) shared.toList().get(2));
			assertThat(open.toString()).doesNotContain("\"country\"", "\"right\"");
			var answered = browser().send("POST", "/api/shares/" + share + "/run/answers",
					"{\"questionNumber\":1,\"answer\":{\"k1\":[\"%s\"]}}".formatted(right(ready.at("/questions/0"))),
					"Game-Token", token);
			assertThat(answered.statusCode()).as(answered.body()).isEqualTo(204);
			var closed = json(browser().send("GET", "/api/shares/" + share + "/run", null, "Game-Token", token), 200);
			assertThat(closed.at("/result/points").asInt()).isEqualTo(1000);
			assertThat(closed.at("/question/design/rows/1/0/blocks/0/country").asString()).hasSize(2);
		}
	}

	@Test
	void practisedItHasOneBestWithSmallIslandsAndOneWithout() {
		for (boolean islands : new boolean[] { true, false }) {
			String which = OCEANIA.formatted("en", islands);
			var ready = ready("oceania-flags", "en", islands);
			var read = json(anna.get("/api/practice?readyId=oceania-flags&language=en&smallIslands=" + islands), 200);
			assertThat(read.path("questions")).hasSize(islands ? 14 : 6);
			assertThat(read.toString()).doesNotContain("\"country\"", "\"right\"");
			int version = read.path("version").asInt();

			var checked = json(anna.change("POST", "/api/practice/check",
					"{%s,\"version\":%d,\"number\":1,\"answer\":{\"k1\":[\"%s\"]}}".formatted(which, version,
							right(ready.at("/questions/0")))),
					200);
			assertThat(checked.at("/result/share").asDouble()).isEqualTo(1);
			assertThat(checked.at("/design/rows/1/0/blocks/0/country").asString()).hasSize(2);

			String answers = ready.path("questions")
					.valueStream()
					.map(question -> "{\"answer\":{\"k1\":[\"%s\"]}}".formatted(right(question)))
					.collect(Collectors.joining(","));
			var result = json(anna.change("POST", "/api/practice/results",
					"{%s,\"version\":%d,\"answers\":[%s]}".formatted(which, version, answers)), 200);
			assertThat(result.at("/best/right").asInt()).isEqualTo(islands ? 14 : 6);
			assertThat(result.at("/best/points").asInt()).isEqualTo(islands ? 14_000 : 6_000);
		}

		var best = json(anna.get("/api/practice/best"), 200).path("best");
		assertThat(best.valueStream()
				.map(each -> tuple(each.path("readyId").asString(), each.path("smallIslands").asBoolean(),
						each.path("right").asInt())))
				.containsExactlyInAnyOrder(tuple("oceania-flags", true, 14), tuple("oceania-flags", false, 6));
	}
}
