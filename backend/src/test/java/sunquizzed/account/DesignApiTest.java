package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.error.ProblemAssertions.assertProblem;
import static sunquizzed.media.Samples.resource;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import sunquizzed.game.LiveClient;
import sunquizzed.media.Samples;
import tools.jackson.databind.JsonNode;

/** Questions and types with a design over the API, see {@code docs/contracts/studio.md}. */
class DesignApiTest extends AccountTest {

	private static final Path FOLDER;
	static {
		try {
			FOLDER = Files.createTempDirectory("media");
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
	}

	@DynamicPropertySource
	static void folder(DynamicPropertyRegistry registry) {
		registry.add("sunquizzed.media.folder", FOLDER::toString);
		registry.add("sunquizzed.media.min-free-bytes", () -> 0);
	}

	private static final String TRUE_OR_FALSE = "7c1e5a90-3b64-4d2f-9e18-a05d6f2b8c31";

	/** A text, a picture if one is given, and two texts of which the first is right. */
	private static String design(String file) {
		String picture = file == null ? ""
				: "[{\"id\":\"a2\",\"blocks\":[{\"id\":\"p\",\"block\":\"media\",\"file\":\"%s\"}]}],".formatted(file);
		return """
				{"rows":[[{"id":"a1","blocks":[{"id":"q","block":"text","text":"Which?"}]}],%s
				  [{"id":"a3","blocks":[{"id":"b1","block":"text","text":"Yes"},{"id":"b2","block":"text","text":"No"}]}]],
				 "asks":[{"id":"k1","do":"click","blocks":["b1","b2"],"pick":"one","right":["b1"]}]}""".formatted(picture);
	}

	private static String question(String id, String design) {
		return """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1000,"design":%s}"""
				.formatted(id, design);
	}

	private Browser anna;

	@BeforeEach
	void start() {
		jdbc.sql("DELETE FROM media_use").update();
		jdbc.sql("DELETE FROM media").update();
		jdbc.sql("DELETE FROM question_type WHERE NOT built_in").update();
		clock.advance(Duration.ofDays(6));
		keycloak.now = clock.instant();
		anna = loggedIn("anna");
	}

	private Browser loggedIn(String name) {
		var browser = browser();
		browser.logIn(name + "-" + UUID.randomUUID());
		return browser;
	}

	private static String upload(Browser browser, byte[] bytes) {
		try {
			var response = HttpClient.newHttpClient()
					.send(browser.upload("/api/media", HttpRequest.BodyPublishers.ofByteArray(bytes)),
							HttpResponse.BodyHandlers.ofString());
			return json(response, 201).path("file").asString();
		}
		catch (IOException | InterruptedException failure) {
			throw new IllegalStateException(failure);
		}
	}

	private static String quiz(Browser browser) {
		return json(browser.change("POST", "/api/quizzes", "{\"title\":\"Designed\"}"), 201).path("id").asString();
	}

	private static HttpResponse<String> add(Browser browser, String quiz, int version, String body) {
		return browser.change("POST", "/api/quizzes/" + quiz + "/questions?version=" + version, body);
	}

	private static void assertFault(HttpResponse<String> response, String pointer, String code) {
		var problem = json(response, 400);
		assertThat(problem.at("/errors/0/pointer").asString()).as(response.body()).isEqualTo(pointer);
		assertThat(problem.at("/errors/0/code").asString()).isEqualTo(code);
		assertThat(problem.path("errors")).hasSize(1);
	}

	@Test
	void aQuestionHasADesignOrTheValuesOfATypeAndMayChangeBetweenThem() {
		String quiz = quiz(anna);
		String id = UUID.randomUUID().toString();
		assertFault(add(anna, quiz, 1, question(id, design(null)).replace("\"design\"",
				"\"typeId\":\"" + TRUE_OR_FALSE + "\",\"design\"")), "/design", "invalid");
		assertFault(add(anna, quiz, 1, question(id, "null")), "/design", "invalid");
		assertFault(add(anna, quiz, 1, question(id, design(null).replace("\"Yes\"", "\"\""))),
				"/design/rows/1/0/blocks/0/text", "required");

		var added = json(add(anna, quiz, 1, question(id, design(null))), 201).at("/questions/0");
		assertThat(added.has("typeId") || added.has("content") || added.has("input") || added.has("scoring"))
				.isFalse();
		assertThat(added.at("/design/asks/0/right/0").asString()).isEqualTo("b1");

		String path = "/api/quizzes/" + quiz + "/questions/" + id;
		var old = json(anna.change("PUT", path + "?version=2", Quizzes.question(id)), 200).at("/questions/0");
		assertThat(old.has("design")).isFalse();
		assertThat(old.has("typeId")).isTrue();
		var again = json(anna.change("PUT", path + "?version=3", question(id, design(null))), 200);
		assertThat(again.at("/questions/0").has("typeId")).isFalse();
	}

	@Test
	void aFileInADesignIsAnOwnOneThatStaysAsLongAsTheQuiz() {
		String picture = upload(anna, Samples.photo());
		String bos = upload(loggedIn("bo"), Samples.photo());
		String sound = upload(anna, resource("sound.mp3"));
		String quiz = quiz(anna);
		String pointer = "/design/rows/1/0/blocks/0/file";
		assertFault(add(anna, quiz, 1, question(UUID.randomUUID().toString(), design(bos))), pointer, "unknown");
		String parts = design(picture).replace("\"block\":\"media\",", "\"block\":\"media\",\"parts\":[],");
		assertFault(add(anna, quiz, 1, question(UUID.randomUUID().toString(), parts)),
				"/design/rows/1/0/blocks/0/parts", "invalid");

		var added = json(add(anna, quiz, 1, question(UUID.randomUUID().toString(), design(picture))), 201);

		assertThat(added.at("/questions/0" + "/design/rows/1/0/blocks/0/width").asInt()).isPositive();
		var files = json(anna.get("/api/media"), 200).path("files");
		var file = files.valueStream().filter(f -> f.path("file").asString().equals(picture)).findFirst().orElseThrow();
		assertThat(file.path("inUse").asBoolean()).isTrue();
		assertThat(file.at("/quizzes/0/id").asString()).isEqualTo(quiz);
		assertProblem(anna.change("DELETE", "/api/media/" + picture, null), 409, "Conflict", "media_in_use");

		assertThat(anna.change("DELETE", "/api/quizzes/" + quiz + "?version=2", null).statusCode()).isEqualTo(204);
		assertThat(jdbc.sql("SELECT count(*) FROM media_use").query(Integer.class).single()).isZero();
		assertThat(jdbc.sql("SELECT doomed FROM media WHERE name = ?").param(picture).query(Boolean.class)
				.optional()).isNotEqualTo(java.util.Optional.of(false));
	}

	@Test
	void aSoundIsStoredWithItsKindAndPartsAndMayBeReadForLong() {
		String sound = upload(anna, resource("sound.mp3"));
		String quiz = quiz(anna);
		String design = design(sound).replace("\"block\":\"media\",",
				"\"block\":\"media\",\"kind\":\"video\",\"parts\":[{\"from\":0,\"to\":1.5}],");
		String body = question(UUID.randomUUID().toString(), design);
		assertFault(add(anna, quiz, 1, body.replace("\"readingTimeSeconds\":3", "\"readingTimeSeconds\":301")),
				"/readingTimeSeconds", "out_of_range");

		var added = json(add(anna, quiz, 1,
				body.replace("\"readingTimeSeconds\":3", "\"readingTimeSeconds\":300")), 201).at("/questions/0");

		assertThat(added.path("readingTimeSeconds").asInt()).isEqualTo(300);
		var block = added.at("/design/rows/1/0/blocks/0");
		assertThat(block.path("kind").asString()).isEqualTo("sound");
		assertThat(block.at("/parts/0/to").asDouble()).isEqualTo(1.5);
		assertThat(block.has("width")).isFalse();
		assertProblem(anna.change("DELETE", "/api/media/" + sound, null), 409, "Conflict", "media_in_use");
	}

	private static HttpResponse<String> make(Browser browser, String name, String design) {
		return browser.change("POST", "/api/question-types", "{\"name\":\"%s\",\"design\":%s}".formatted(name, design));
	}

	/** A layout of one row of {@code count} texts to pick among, the first of them {@code text}. */
	private static String layout(String text, int count) {
		var blocks = IntStream.range(0, count)
				.mapToObj(i -> i == 0 ? "{\"id\":\"c0\",\"block\":\"text\",\"text\":\"%s\"}".formatted(text)
						: "{\"id\":\"c%d\",\"block\":\"text\"}".formatted(i))
				.toList();
		var ids = IntStream.range(0, count).mapToObj(i -> "\"c" + i + "\"").toList();
		return """
				{"rows":[[{"id":"a","blocks":%s}]],"asks":[{"id":"k","do":"click","blocks":%s,"pick":"many"}]}"""
				.formatted(blocks, ids);
	}

	@Test
	void equalLayoutsAreOneTypeAlsoWhenMadeAtOnce() throws Exception {
		var bo = loggedIn("bo");
		List<HttpResponse<String>> answers;
		try (var threads = Executors.newFixedThreadPool(8)) {
			var tasks = IntStream.range(0, 8)
					.mapToObj(i -> threads.submit(() -> make(i % 2 == 0 ? anna : bo, "Mine", layout("", 3))))
					.toList();
			answers = tasks.stream().map(task -> {
				try {
					return task.get();
				}
				catch (Exception failure) {
					throw new IllegalStateException(failure);
				}
			}).toList();
		}
		assertThat(answers).extracting(HttpResponse::statusCode).containsOnlyOnce(201).containsOnly(200, 201);
		assertThat(answers).extracting(a -> tools.jackson.databind.json.JsonMapper.builder().build()
				.readTree(a.body()).path("id").asString()).containsOnly(json(answers.getFirst(),
						answers.getFirst().statusCode()).path("id").asString());

		var more = json(make(anna, "More", layout("", 5)), 200);
		assertThat(more.at("/design/rows/0/0/blocks")).hasSize(3);
		assertThat(more.has("content") || more.has("input") || more.has("scoring")).isFalse();
		json(make(anna, "With a text", layout("None of them", 3)), 201);
		assertFault(make(anna, "Right", layout("", 3).replace("\"pick\"", "\"right\":[\"c0\"],\"pick\"")),
				"/design/asks/0/right", "invalid");
		assertFault(anna.change("POST", "/api/question-types",
				"{\"name\":\"Both\",\"content\":[],\"design\":" + layout("", 2) + "}"), "/design", "invalid");
		// A design type is none for a question of values.
		assertFault(add(anna, quiz(anna), 1, Quizzes.question(UUID.randomUUID().toString())
				.replace("0d7835a3-52f2-4291-9a76-09498e903d3f", TRUE_OR_FALSE)), "/typeId", "unknown");
	}

	@Test
	void theBuiltInLayoutsAreFoundAgainAndCanBeListedRenamedByNoHost() {
		var types = json(anna.get("/api/question-types"), 200).path("questionTypes").valueStream()
				.filter(type -> type.has("design"))
				.toList();

		assertThat(types).extracting(type -> type.path("name").asString()).containsExactly("True or false",
				"Pick the right answer", "Pick the right picture", "Picture beside the answers", "Pin on the map",
				"Name on the map", "Write the answer", "Place on a scale", "Clues", "Make pairs",
				"Sort into groups", "Listen and answer");
		assertThat(types.getFirst().path("id").asString()).isEqualTo(TRUE_OR_FALSE);
		for (JsonNode type : types) {
			var found = json(make(anna, "Again", type.path("design").toString()), 200);
			assertThat(found.path("id")).isEqualTo(type.path("id"));
			assertThat(found.path("design")).isEqualTo(type.path("design"));
		}
	}

	/** A marked map with names to pin Burkina Faso on. */
	private static final String PIN_ON_BF = """
			{"rows":[[{"id":"a1","blocks":[{"id":"q","block":"text","text":"Where?"}]}],
			  [{"id":"a2","blocks":[{"id":"m","block":"map","view":{"west":-25,"south":34,"east":45,"north":71},
			    "country":"SE","layers":["borders","names","townNames","regionNames"],
			    "marks":[{"area":"SE-M"},{"lat":59.33,"lon":18.07,"name":"Stockholm"}]}]}]],
			 "asks":[{"id":"k1","do":"pin","blocks":["m"],"right":{"area":"BF"}}]}""";

	private static HttpResponse<String> pin(Browser browser, Player.Hosted game, String token, String answer) {
		return browser.send("POST", "/api/games/" + game.pin() + "/answers",
				"{\"questionNumber\":1,\"answer\":%s}".formatted(answer), "Game-Token", token, "X-XSRF-TOKEN",
				browser.cookie("XSRF-TOKEN"));
	}

	/** What holds while the question is not closed, for the whole of what one participant is sent. */
	private static void assertKept(JsonNode state) {
		assertThat(state.toString()).doesNotContain("\"right\"", "solution", "BF", "\"names\"", "Stockholm", "given");
	}

	@Test
	void aPinIsPlayedWithoutGivingAnythingAwayAndIsInTheHistory() throws Exception {
		String quiz = quiz(anna);
		json(add(anna, quiz, 1, question(UUID.randomUUID().toString(), PIN_ON_BF)), 201);
		var game = host(anna, quiz);
		var bo = loggedIn("bo");
		String token = join(bo, game, "Bo");
		var cleo = loggedIn("cleo");
		String second = join(cleo, game, "Cleo");

		try (var host = LiveClient.subscribed(port(), game.token());
				var player = LiveClient.subscribed(port(), token)) {
			game.advance("LOBBY", 0);
			for (var client : List.of(host, player)) {
				var reading = client.stateWhere(state -> state.path("state").asString().equals("QUESTION_READING"));
				assertKept(reading);
				assertThat(reading.at("/question/design/rows/1/0/blocks/0").toString())
						.isEqualTo("{\"id\":\"m\",\"block\":\"map\",\"hidden\":true}");
			}
			clock.advance(Duration.ofSeconds(3));
			for (var client : List.of(host, player)) {
				var open = client.stateWhere(state -> state.path("state").asString().equals("QUESTION_OPEN"));
				assertKept(open);
				var map = open.at("/question/design/rows/1/0/blocks/0");
				// A country is asked for: its names go, those of regions and towns stay.
				assertThat(map.path("layers").toString()).isEqualTo("[\"borders\",\"townNames\",\"regionNames\"]");
				assertThat(map.path("marks").toString())
						.isEqualTo("[{\"area\":\"SE-M\"},{\"lat\":59.33,\"lon\":18.07}]");
			}
			assertFault(pin(bo, game, token, "{\"k1\":{\"lat\":91,\"lon\":0}}"), "/answer/k1/lat", "out_of_range");
			// In Ghana, and then in Ouagadougou.
			assertThat(pin(bo, game, token, "{\"k1\":{\"lat\":7.0,\"lon\":-1.0}}").statusCode()).isEqualTo(204);
			assertKept(player.stateWhere(state -> state.has("answer")));
			assertThat(pin(cleo, game, second, "{\"k1\":{\"lat\":12.37,\"lon\":-1.52}}").statusCode())
					.isEqualTo(204);

			var closed = host.stateWhere(state -> state.path("state").asString().equals("QUESTION_CLOSED"));
			assertThat(closed.path("solution").toString()).isEqualTo("{\"k1\":{\"area\":\"BF\"}}");
			assertThat(closed.at("/question/design").toString()).contains("\"names\"", "Stockholm")
					.doesNotContain("\"right\"");
			assertThat(closed.at("/answers/given/k1").toString()).isEqualTo(
					"[{\"answer\":{\"lat\":12.37,\"lon\":-1.52},\"nickname\":\"Cleo\",\"share\":1.0},"
							+ "{\"answer\":{\"lat\":7.0,\"lon\":-1.0},\"nickname\":\"Bo\",\"share\":0.0}]");
			assertThat(closed.path("answers").has("counts")).isFalse();
			var bos = player.stateWhere(state -> state.path("state").asString().equals("QUESTION_CLOSED"));
			assertThat(bos.has("answers")).isFalse();
			assertThat(bos.at("/result/points").asInt()).isZero();
		}
		game.finish();

		var played = history(bo);
		assertThat(played.path("design").toString()).contains("Stockholm", "\"names\"").doesNotContain("\"right\"");
		assertThat(played.path("solution").toString()).isEqualTo("{\"k1\":{\"area\":\"BF\"}}");
		assertThat(played.path("answer").toString()).isEqualTo("{\"k1\":{\"lat\":7.0,\"lon\":-1.0}}");
	}

	@Test
	void aTrialGameHoldsAMapAndItsMarks() throws Exception {
		String quiz = quiz(anna);
		json(add(anna, quiz, 1, question(UUID.randomUUID().toString(), PIN_ON_BF)
				.replace("\"readingTimeSeconds\":3", "\"readingTimeSeconds\":0")), 201);
		var trial = json(anna.change("POST", "/api/games", "{\"quizId\":\"%s\",\"trial\":true}".formatted(quiz)), 201);
		var game = new Player.Hosted(anna, trial.path("pin").asString(), trial.path("token").asString());
		game.advance("LOBBY", 0);

		try (var player = LiveClient.subscribed(port(), trial.path("playerToken").asString())) {
			var open = player.state();
			assertKept(open);
			assertThat(open.at("/question/design/rows/1/0/blocks/0/marks")).hasSize(2);
		}
	}

	@Test
	void aQuestionOfSeveralPartsMayTakeTenMinutesHasNoSpeedBonusAndShowsItsPartsInTheHistory() throws Exception {
		String quiz = quiz(anna);
		String several = """
				{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"},{"id":"g","block":"field"}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}},
				   {"id":"k2","do":"type","blocks":["g"],"right":{"texts":["Bergen"]}}],"minus":{"missed":5}}""";
		String body = question(UUID.randomUUID().toString(), several)
				.replace("\"readingTimeSeconds\":3", "\"readingTimeSeconds\":0");
		assertFault(add(anna, quiz, 1, body.replace("\"timeLimitSeconds\":20", "\"timeLimitSeconds\":601")),
				"/timeLimitSeconds", "out_of_range");
		json(add(anna, quiz, 1, body.replace("\"timeLimitSeconds\":20", "\"timeLimitSeconds\":600")), 201);
		var game = host(anna, quiz);
		var bo = loggedIn("bo");
		String token = join(bo, game, "Bo");
		join(loggedIn("cleo"), game, "Cleo");
		game.advance("LOBBY", 0);

		assertThat(bo.send("PUT", "/api/games/" + game.pin() + "/draft",
				"{\"questionNumber\":1,\"answer\":{\"k1\":\"Oslo\"}}", "Game-Token", token, "X-XSRF-TOKEN",
				bo.cookie("XSRF-TOKEN")).statusCode()).isEqualTo(204);
		try (var player = LiveClient.subscribed(port(), token)) {
			var open = player.state();
			assertThat(open.at("/draft/k1").asString()).isEqualTo("Oslo");
			assertThat(open.at("/question/timing").asString()).isEqualTo("limit");
		}
		game.advance("QUESTION_OPEN", 1);
		game.finish();

		var played = history(bo);
		assertThat(played.path("points").asInt()).isEqualTo(995);
		assertThat(List.of(played.path("right").asInt(), played.path("wrong").asInt(), played.path("missed").asInt()))
				.containsExactly(1, 0, 1);
		assertThat(played.path("answer").toString()).isEqualTo("{\"k1\":\"Oslo\"}");
		assertThat(played.path("shares").toString()).isEqualTo("{\"k1\":1.0}");
		assertThat(played.path("design").path("minus").path("missed").asInt()).isEqualTo(5);
	}

	private JsonNode history(Browser browser) throws InterruptedException {
		long until = System.nanoTime() + Duration.ofSeconds(15).toNanos();
		JsonNode games;
		do {
			assertThat(System.nanoTime()).isLessThan(until);
			Thread.sleep(20);
			games = json(browser.get("/api/results/played"), 200).path("games");
		}
		while (games.isEmpty());
		return json(browser.get("/api/results/played/" + games.get(0).path("gameId").asString()), 200)
				.at("/questions/0");
	}

	@Test
	void aDesignIsPlayedAndIsInTheHistory() throws Exception {
		String quiz = quiz(anna);
		json(add(anna, quiz, 1, question(UUID.randomUUID().toString(), design(null))
				.replace("\"readingTimeSeconds\":3", "\"readingTimeSeconds\":0")), 201);
		var game = host(anna, quiz);
		var bo = loggedIn("bo");
		String token = join(bo, game, "Bo");
		game.advance("LOBBY", 0);

		try (var live = LiveClient.subscribed(port(), token)) {
			assertThat(live.state().at("/question/design").toString()).contains("Yes").doesNotContain("right");
		}
		var answered = bo.change("POST", "/api/games/" + game.pin() + "/answers", "{}");
		assertThat(answered.statusCode()).isNotEqualTo(204);
		assertThat(bo.send("POST", "/api/games/" + game.pin() + "/answers",
				"{\"questionNumber\":1,\"answer\":{\"k1\":[\"b1\"]}}", "Game-Token", token, "X-XSRF-TOKEN",
				bo.cookie("XSRF-TOKEN")).statusCode()).isEqualTo(204);
		game.finish();

		var played = history(bo);
		assertThat(played.path("design").toString()).contains("Which?").doesNotContain("right");
		assertThat(played.path("solution").toString()).isEqualTo("{\"k1\":[\"b1\"]}");
		assertThat(played.path("answer").toString()).isEqualTo("{\"k1\":[\"b1\"]}");
		assertThat(played.path("points").asInt()).isPositive();
		assertThat(played.has("content") || played.has("input")).isFalse();
	}
}
