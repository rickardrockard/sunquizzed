package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.json;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import sunquizzed.game.LiveClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Sets of marks in a game, and the quizzes that come with the app. */
class NameApiTest extends AccountTest {

	private static final List<String> READY = List.of("africa-countries", "asia-countries", "europe-countries",
			"north-america-countries", "south-america-countries", "oceania-countries", "world-countries",
			"europe-capitals", "sweden-regions", "africa-flags", "asia-flags", "europe-flags", "north-america-flags",
			"south-america-flags", "oceania-flags");

	private Browser anna;

	@BeforeEach
	void logIn() {
		clock.advance(Duration.ofDays(6));
		keycloak.now = clock.instant();
		anna = browser();
		anna.logIn("anna-" + UUID.randomUUID());
	}

	/** Checked by saving each question as a quiz's own. */
	@Test
	void everyReadyQuizIsAQuizInBothLanguages() {
		for (String language : List.of("sv", "en")) {
			var listed = json(anna.get("/api/ready-quizzes?language=" + language), 200).path("quizzes");
			assertThat(listed).extracting(quiz -> quiz.path("id").asString()).containsExactlyElementsOf(READY);
			for (JsonNode summary : listed) {
				// A quiz of its own for each: together they have more questions than one holds.
				String quiz = json(anna.change("POST", "/api/quizzes", "{\"title\":\"Own\"}"), 201).path("id")
						.asString();
				int version = 1;
				assertThat(summary.path("title").asString()).isNotBlank();
				var ready = json(anna.get("/api/ready-quizzes/" + summary.path("id").asString() + "?language="
						+ language), 200);
				assertThat(ready.path("questions")).hasSize(summary.path("questionCount").asInt());
				for (JsonNode question : ready.path("questions")) {
					var body = (ObjectNode) question.deepCopy();
					body.put("id", UUID.randomUUID().toString());
					json(anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=" + version++,
							body.toString()), 201);
				}
			}
		}
	}

	/** Malta and Cyprus are ringed, and the rings reach below their coasts. */
	@Test
	void theViewsOfEuropeLeaveRoomSouthOfTheIslands() {
		for (String id : List.of("europe-countries", "europe-capitals")) {
			var ready = json(anna.get("/api/ready-quizzes/" + id + "?language=en"), 200);
			assertThat(ready.at("/questions/0/design/rows/1/0/blocks/0/view/south").asInt()).isLessThanOrEqualTo(31);
		}
	}

	@Test
	void aCopyIsAnOwnQuizAndKeepsTheRuleOfItsSet() {
		var copy = json(anna.change("POST", "/api/quizzes", "{\"readyId\":\"europe-countries\",\"language\":\"sv\"}"),
				201);

		var stored = json(anna.get("/api/quizzes/" + copy.path("id").asString()), 200);
		assertThat(stored.path("title").asString()).isEqualTo("Europas länder");
		assertThat(stored.path("timing").asString()).isEqualTo("limit");
		var map = stored.at("/questions/0/design/rows/1/0/blocks/0");
		assertThat(map.path("set").path("what").asString()).isEqualTo("countries");
		assertThat(map.path("set").path("of").asString()).isEqualTo("europe");
		assertThat(map.has("marks")).isFalse();
		assertThat(stored.at("/questions/0/design/rows/0/0/blocks/0/text").asString())
				.isEqualTo("Sätt namn på Europas länder.");
	}

	@Test
	void whatThereIsNotIsRefused() {
		var guest = browser();
		guest.get("/api/account");
		json(guest.change("POST", "/api/games", "{\"readyId\":\"europe-countries\",\"language\":\"sv\"}"), 401);
		json(anna.get("/api/ready-quizzes/mars-countries?language=sv"), 404);
		json(anna.get("/api/ready-quizzes?language=de"), 400);
		json(anna.get("/api/ready-quizzes/europe-countries"), 400);
		json(anna.change("POST", "/api/quizzes", "{\"readyId\":\"mars-countries\",\"language\":\"sv\"}"), 404);
		json(anna.change("POST", "/api/quizzes",
				"{\"readyId\":\"europe-countries\",\"language\":\"sv\",\"title\":\"Mine\"}"), 400);
		json(anna.change("POST", "/api/games", "{\"readyId\":\"europe-countries\"}"), 400);
		json(anna.change("POST", "/api/games",
				"{\"readyId\":\"europe-countries\",\"language\":\"sv\",\"quizId\":\"%s\"}".formatted(UUID.randomUUID())),
				400);
	}

	@Test
	void smallIslandCountriesAreWithUnlessLeftOut() {
		var listed = json(anna.get("/api/ready-quizzes?language=sv"), 200).path("quizzes");
		var withIslands = listed.valueStream()
				.filter(quiz -> quiz.has("partsWithoutSmallIslands"))
				.map(quiz -> quiz.path("id").asString())
				.toList();
		assertThat(withIslands).contains("europe-countries", "europe-capitals", "world-countries")
				.doesNotContain("sweden-regions");
		// Those of flags have no map, and are FlagQuizApiTest's.
		for (JsonNode summary : listed.valueStream()
				.filter(quiz -> !quiz.path("id").asString().endsWith("-flags"))
				.toList()) {
			String id = summary.path("id").asString();
			for (boolean islands : new boolean[] { true, false }) {
				int expected = summary.path(!islands && summary.has("partsWithoutSmallIslands")
						? "partsWithoutSmallIslands" : "parts").asInt();
				var copy = json(anna.change("POST", "/api/quizzes",
						"{\"readyId\":\"%s\",\"language\":\"sv\",\"smallIslands\":%s}".formatted(id, islands)), 201);
				var design = copy.at("/questions/0/design");
				assertThat(design.at("/rows/1/0/blocks/0/set/islands").asBoolean(false))
						.isEqualTo(islands && !id.equals("sweden-regions"));
				assertThat(named(id, islands)).as(id).isEqualTo(expected);
			}
		}
		var europe = listed.valueStream()
				.filter(quiz -> quiz.path("id").asString().equals("europe-countries"))
				.findFirst()
				.orElseThrow();
		assertThat(europe.path("parts").asInt()).isGreaterThan(europe.path("partsWithoutSmallIslands").asInt());
		// Left out, they are with: Malta is one.
		var asItIs = json(anna.get("/api/ready-quizzes/europe-countries?language=sv"), 200);
		assertThat(asItIs.at("/questions/0/design/rows/1/0/blocks/0/set/islands").asBoolean()).isTrue();
		json(anna.get("/api/ready-quizzes/europe-countries?language=sv&smallIslands=perhaps"), 400);
	}

	/** How many marks a game of the ready quiz asks to be named, once its question is open. */
	private int named(String id, boolean islands) {
		// A host of its own: one account holds only a few games at once.
		var host1 = browser();
		host1.logIn("host-" + UUID.randomUUID());
		var created = json(host1.change("POST", "/api/games",
				"{\"readyId\":\"%s\",\"language\":\"sv\",\"smallIslands\":%s}".formatted(id, islands)), 201);
		var game = new Player.Hosted(host1, created.path("pin").asString(), created.path("token").asString());
		var bo = browser();
		bo.logIn("bo-" + UUID.randomUUID());
		join(bo, game, "Bo");
		try (var host = LiveClient.subscribed(port(), game.token())) {
			game.advance("LOBBY", 0);
			clock.advance(Duration.ofSeconds(5));
			return host.stateWhere(state -> state.path("state").asString().equals("QUESTION_OPEN"))
					.at("/question/design/rows/1/0/blocks/0/marks")
					.size();
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
	}

	@Test
	void aReadyQuizIsPlayedAsItIsAndNamedMarkByMark() throws Exception {
		var created = json(anna.change("POST", "/api/games", "{\"readyId\":\"sweden-regions\",\"language\":\"en\"}"),
				201);
		var game = new Player.Hosted(anna, created.path("pin").asString(), created.path("token").asString());
		var bo = browser();
		bo.logIn("bo-" + UUID.randomUUID());
		String token = join(bo, game, "Bo");

		try (var host = LiveClient.subscribed(port(), game.token());
				var player = LiveClient.subscribed(port(), token)) {
			game.advance("LOBBY", 0);
			clock.advance(Duration.ofSeconds(5));
			var open = player.stateWhere(state -> state.path("state").asString().equals("QUESTION_OPEN"));
			var map = open.at("/question/design/rows/1/0/blocks/0");
			assertThat(map.path("marks")).hasSize(21);
			assertThat(map.has("set")).isFalse();
			assertThat(map.path("layers").toString()).doesNotContain("regionNames");
			assertThat(open.has("solution")).isFalse();
			var response = bo.send("POST", "/api/games/" + game.pin() + "/answers",
					"{\"questionNumber\":1,\"answer\":{\"k1\":{\"SE-AB\":\"SE-AB\",\"SE-M\":\"SE-AB\"}}}", "Game-Token",
					token, "X-XSRF-TOKEN", bo.cookie("XSRF-TOKEN"));
			assertThat(response.statusCode()).as(response.body()).isEqualTo(204);

			var closed = host.stateWhere(state -> state.path("state").asString().equals("QUESTION_CLOSED"));
			assertThat(closed.at("/solution/k1")).hasSize(21);
			assertThat(closed.at("/answers/counts/k1/SE-AB").asInt()).isEqualTo(1);
			assertThat(closed.at("/answers/counts/k1/SE-M").asInt()).isZero();
			var result = player.stateWhere(state -> state.path("state").asString().equals("QUESTION_CLOSED"))
					.path("result");
			assertThat(result.path("right").asInt()).isEqualTo(1);
			assertThat(result.path("wrong").asInt()).isEqualTo(1);
			assertThat(result.path("missed").asInt()).isEqualTo(19);
			assertThat(result.path("points").asInt()).isEqualTo(1);
		}
		game.finish();

		long until = System.nanoTime() + Duration.ofSeconds(15).toNanos();
		JsonNode played;
		do {
			assertThat(System.nanoTime()).isLessThan(until);
			Thread.sleep(20);
			played = json(bo.get("/api/results/played"), 200).path("games");
		}
		while (played.isEmpty());
		assertThat(played.get(0).toString()).contains("Regions of Sweden");
	}
}
