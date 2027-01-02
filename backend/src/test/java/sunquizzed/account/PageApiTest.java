package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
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
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import sunquizzed.flag.Flags;
import sunquizzed.game.LiveClient;
import sunquizzed.media.Samples;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.quiz.QuizCopies;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Info pages in a quiz and in its copy, see {@code docs/contracts/pages.md}. */
class PageApiTest extends AccountTest {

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

	private static final String QUESTION = """
			{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"}]}]],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}}]}""";

	@Autowired
	QuizCopies copies;

	@Autowired
	QuestionTypes types;

	@Autowired
	Flags flags;

	@Autowired
	JsonMapper mapper;

	private Browser anna;

	@BeforeEach
	void logIn() {
		pass(Duration.ofDays(6));
		anna = loggedIn("anna");
	}

	@AfterEach
	void remove() {
		jdbc.sql("DELETE FROM share").update();
		jdbc.sql("DELETE FROM quiz").update();
		jdbc.sql("DELETE FROM media_use").update();
		jdbc.sql("DELETE FROM media").update();
	}

	private Browser loggedIn(String name) {
		var browser = browser();
		browser.logIn(name + "-" + UUID.randomUUID());
		return browser;
	}

	/** A page with a text, and what else is given as further blocks. */
	private static String page(String text, String... blocks) {
		var more = new StringBuilder();
		for (String block : blocks) {
			more.append(',').append(block);
		}
		return """
				{"rows":[[{"id":"a1","blocks":[{"id":"t","block":"text","text":"%s"}%s]}]],"asks":[]}"""
				.formatted(text, more);
	}

	private static String entry(String id, String design) {
		return """
				{"id":"%s","timing":"limit","timeLimitSeconds":60,"readingTimeSeconds":0,"maxPoints":1000,
				 "design":%s}""".formatted(id, design);
	}

	/** As a client sends a page: without time and points. */
	private static String bare(String id, String design) {
		return "{\"id\":\"%s\",\"design\":%s}".formatted(id, design);
	}

	private String quiz() {
		return json(anna.change("POST", "/api/quizzes", "{\"title\":\"Paged\"}"), 201).path("id").asString();
	}

	private HttpResponse<String> add(String quiz, int version, String body, String before) {
		return anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=" + version
				+ (before == null ? "" : "&before=" + before), body);
	}

	/** Adds an entry last, and returns its id. */
	private String added(String quiz, String design) {
		String id = UUID.randomUUID().toString();
		int version = read(quiz).path("version").asInt();
		json(add(quiz, version, entry(id, design), null), 201);
		return id;
	}

	private JsonNode read(String quiz) {
		return json(anna.get("/api/quizzes/" + quiz), 200);
	}

	private static List<String> ids(JsonNode quiz) {
		return quiz.path("questions").valueStream().map(question -> question.path("id").asString()).toList();
	}

	private int questionCount(String quiz) {
		return json(anna.get("/api/quizzes"), 200).path("quizzes").valueStream()
				.filter(listed -> listed.path("id").asString().equals(quiz))
				.findFirst().orElseThrow().path("questionCount").asInt();
	}

	private String upload(byte[] bytes) {
		try {
			var response = HttpClient.newHttpClient()
					.send(anna.upload("/api/media", HttpRequest.BodyPublishers.ofByteArray(bytes)),
							HttpResponse.BodyHandlers.ofString());
			return json(response, 201).path("file").asString();
		}
		catch (IOException | InterruptedException failure) {
			throw new IllegalStateException(failure);
		}
	}

	private static String media(String id, String file) {
		return "{\"id\":\"%s\",\"block\":\"media\",\"file\":\"%s\"}".formatted(id, file);
	}

	private static final String SET_MAP = """
			{"id":"m","block":"map","view":{"west":-180,"south":-60,"east":180,"north":80},"layers":["borders"],
			 "set":{"what":"countries","of":"oceania"}}""";

	@Test
	void aPageIsStoredReadReplacedMovedAndDeletedAndItsFilesAreHeld() {
		String picture = upload(Samples.photo());
		String sound = upload(resource("sound.mp3"));
		String video = upload(resource("video.mp4"));
		String flag = flags.all().getFirst().file();
		String quiz = quiz();
		String question = added(quiz, QUESTION);
		String id = UUID.randomUUID().toString();

		var stored = json(add(quiz, 2, bare(id, page("Part 1", media("p", picture), media("g", flag),
				media("s", sound), media("v", video), SET_MAP)), null), 201);

		var read = read(quiz);
		assertThat(read).isEqualTo(stored);
		var page = read.at("/questions/1");
		assertThat(page.propertyNames()).containsExactly("id", "design");
		assertThat(page.at("/design/rows/0/0/blocks/1/width").asInt()).isPositive();
		assertThat(page.at("/design/rows/0/0/blocks/2/kind").asString()).isEqualTo("flag");
		assertThat(page.at("/design/rows/0/0/blocks/3/kind").asString()).isEqualTo("sound");
		// A question is answered as before, with a null for the timing that follows the quiz.
		assertThat(json(add(quiz, 3, """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1000,"design":%s}"""
				.formatted(UUID.randomUUID(), QUESTION), null), 201).at("/questions/2").propertyNames())
				.containsExactly("id", "timing", "timeLimitSeconds", "readingTimeSeconds", "maxPoints", "design");
		assertThat(read(quiz).at("/questions/2/timing").isNull()).isTrue();
		assertThat(questionCount(quiz)).isEqualTo(2);
		for (String file : List.of(picture, sound, video)) {
			assertProblem(anna.change("DELETE", "/api/media/" + file, null), 409, "Conflict", "media_in_use");
		}
		var copy = copies.playableCopy(UUID.fromString(quiz), owner(quiz));
		assertThat(copy.files(types.asks())).containsExactlyInAnyOrder(picture, flag, sound, video);

		// To a question, and back.
		String path = "/api/quizzes/" + quiz + "/questions/" + id + "?version=";
		var asked = json(anna.change("PUT", path + 4, entry(id, QUESTION)), 200).at("/questions/1");
		assertThat(asked.path("maxPoints").asInt()).isEqualTo(1000);
		assertThat(questionCount(quiz)).isEqualTo(3);
		var again = json(anna.change("PUT", path + 5, bare(id, page("Again", media("p", picture)))), 200)
				.at("/questions/1");
		assertThat(again.propertyNames()).containsExactly("id", "design");

		var moved = json(anna.change("PUT", "/api/quizzes/" + quiz + "/question-order?version=6",
				"{\"questionIds\":[\"%s\",\"%s\",\"%s\"]}".formatted(id, question, ids(read(quiz)).get(2))), 200);
		assertThat(ids(moved)).startsWith(id, question);

		assertThat(ids(json(anna.change("DELETE", path + 7, null), 200))).doesNotContain(id);
		assertThat(jdbc.sql("SELECT count(*) FROM media_use WHERE question_id = ?::uuid").param(id)
				.query(Integer.class).single()).isZero();
	}

	private UUID owner(String quiz) {
		return jdbc.sql("SELECT owner_id FROM quiz WHERE id = ?::uuid").param(quiz).query(UUID.class).single();
	}

	@Test
	void aPageNeedsNoTimeOrPointsAndIgnoresThem() {
		String quiz = quiz();
		String id = UUID.randomUUID().toString();

		var added = json(add(quiz, 1, """
				{"id":"%s","timing":"soon","timeLimitSeconds":-1,"readingTimeSeconds":100000,"maxPoints":99999,
				 "design":%s}""".formatted(id, page("Rules")), null), 201);

		assertThat(added.at("/questions/0").propertyNames()).containsExactly("id", "design");
		json(anna.change("PATCH", "/api/quizzes/" + quiz + "?version=2", "{\"timing\":\"none\"}"), 200);
		json(anna.change("PATCH", "/api/quizzes/" + quiz + "?version=3", "{\"timing\":\"speed\"}"), 200);
		assertThat(jdbc.sql("""
				SELECT concat_ws(' ', coalesce(timing, 'null'), time_limit_seconds, reading_time_seconds, max_points)
				FROM question WHERE id = ?::uuid""").param(id).query(String.class).single()).isEqualTo("null 0 0 0");

		// A question still needs them.
		assertThat(add(quiz, 4, bare(UUID.randomUUID().toString(), QUESTION), null).body())
				.contains("/timeLimitSeconds", "/readingTimeSeconds", "/maxPoints");
		// And what a page may not hold is refused over the API too.
		var refused = json(add(quiz, 4, bare(UUID.randomUUID().toString(),
				page("?", "{\"id\":\"f\",\"block\":\"field\"}")), null), 400);
		assertThat(refused.at("/errors/0/pointer").asString()).isEqualTo("/design/rows/0/0/blocks/1");
		assertThat(refused.at("/errors/0/code").asString()).isEqualTo("invalid");
		assertThat(ids(read(quiz))).containsExactly(id);
	}

	@Test
	void anEntryIsAddedBeforeAnother() {
		String quiz = quiz();
		String first = added(quiz, QUESTION);
		String second = added(quiz, QUESTION);
		String opening = UUID.randomUUID().toString();
		String between = UUID.randomUUID().toString();

		json(add(quiz, 3, bare(opening, page("Welcome")), first), 201);
		var read = json(add(quiz, 4, bare(between, page("Part 2")), second), 201);
		assertThat(ids(read)).containsExactly(opening, first, between, second);
		// Also a question, and one before a page.
		String third = UUID.randomUUID().toString();
		assertThat(ids(json(add(quiz, 5, entry(third, QUESTION), between), 201)))
				.containsExactly(opening, first, third, between, second);

		String other = quiz();
		String elsewhere = added(other, QUESTION);
		var before = read(quiz);
		for (String unknown : List.of(UUID.randomUUID().toString(), elsewhere)) {
			assertProblem(add(quiz, 6, bare(UUID.randomUUID().toString(), page("No")), unknown), 404, "Not Found",
					"question_not_found");
		}
		assertProblem(add(quiz, 6, bare(UUID.randomUUID().toString(), page("No")), "1"), 400, "Bad Request",
				"malformed_request");
		assertProblem(add(quiz, 5, bare(UUID.randomUUID().toString(), page("No")), UUID.randomUUID().toString()),
				409, "Conflict", "quiz_changed");
		// A refused entry moves nothing.
		assertThat(add(quiz, 6, bare(first, page("Twice")), opening).body()).contains("duplicate");
		assertThat(read(quiz)).isEqualTo(before);
		assertThat(jdbc.sql("SELECT string_agg(position::text, ',' ORDER BY position) FROM question "
				+ "WHERE quiz_id = ?::uuid").param(quiz).query(String.class).single()).isEqualTo("1,2,3,4,5");
		assertThat(ids(read(other))).containsExactly(elsewhere);
		// Last, after all that has been moved.
		assertThat(ids(json(add(quiz, 6, bare(UUID.randomUUID().toString(), page("End")), null), 201)))
				.startsWith(opening, first, third, between, second).hasSize(6);
	}

	@Test
	void ofAddsAtTheSameMomentBeforeTheSameEntryOneCounts() throws Exception {
		String quiz = quiz();
		String question = added(quiz, QUESTION);

		List<Integer> statuses;
		try (var threads = Executors.newFixedThreadPool(8)) {
			statuses = IntStream.range(0, 8)
					.mapToObj(i -> threads.submit(() -> add(quiz, 2,
							bare(UUID.randomUUID().toString(), page("p" + i)), question).statusCode()))
					.toList()
					.stream()
					.map(future -> {
						try {
							return future.get();
						}
						catch (Exception failure) {
							throw new IllegalStateException(failure);
						}
					})
					.toList();
		}

		assertThat(statuses).containsOnlyOnce(201).containsOnly(201, 409);
		assertThat(ids(read(quiz))).hasSize(2).last().isEqualTo(question);
	}

	@Test
	void questionsAndPagesTogetherAreAtMostAHundred() {
		String quiz = quiz();
		String question = added(quiz, QUESTION);
		jdbc.sql("""
				INSERT INTO question (id, quiz_id, position, time_limit_seconds, reading_time_seconds, max_points,
					design, format)
				SELECT gen_random_uuid(), quiz_id, 1 + n, time_limit_seconds, reading_time_seconds, max_points,
					design, format
				FROM question, generate_series(1, 98) n WHERE id = ?::uuid""").param(question).update();

		json(add(quiz, 2, bare(UUID.randomUUID().toString(), page("Last")), question), 201);
		var full = json(add(quiz, 3, bare(UUID.randomUUID().toString(), page("One more")), question), 400);

		assertThat(full.at("/errors/0/code").asString()).isEqualTo("too_many");
		assertThat(full.at("/errors/0/params/max").asInt()).isEqualTo(100);
		assertThat(ids(read(quiz))).hasSize(100);
		assertThat(questionCount(quiz)).isEqualTo(99);
	}

	@Test
	void theCopyTakesThePagesApart() {
		String quiz = quiz();
		added(quiz, page("Welcome"));
		added(quiz, page("Rules", SET_MAP));
		added(quiz, QUESTION);
		added(quiz, QUESTION);
		added(quiz, page("Part 2"));
		added(quiz, QUESTION);
		added(quiz, page("Thanks"));

		var copy = copies.playableCopy(UUID.fromString(quiz), owner(quiz));

		assertThat(copy.questions()).hasSize(3).noneMatch(each -> each.design().path("asks").isEmpty());
		assertThat(copy.pages())
				.extracting(QuizCopy.Page::after, each -> each.design().at("/rows/0/0/blocks/0/text").asString())
				.containsExactly(tuple(0, "Welcome"), tuple(0, "Rules"), tuple(2, "Part 2"), tuple(3, "Thanks"));
		var map = copy.pages().get(1).design().at("/rows/0/0/blocks/1");
		assertThat(map.has("set")).isFalse();
		assertThat(map.path("marks")).isNotEmpty();

		// As it is saved with a game, and as a game was saved before there were pages.
		var saved = mapper.valueToTree(copy);
		assertThat(mapper.treeToValue(saved, QuizCopy.class)).isEqualTo(copy);
		((tools.jackson.databind.node.ObjectNode) saved).remove("pages");
		var old = mapper.treeToValue(saved, QuizCopy.class);
		assertThat(old.pages()).isEmpty();
		assertThat(old.questions()).isEqualTo(copy.questions());
	}

	@Test
	void aQuizOfPagesOnlyCannotBePlayed() {
		String quiz = quiz();
		added(quiz, page("Only this"));

		assertThat(questionCount(quiz)).isZero();
		for (var response : List.of(Quizzes.startGame(anna, quiz),
				anna.change("POST", "/api/games", "{\"quizId\":\"%s\",\"trial\":true}".formatted(quiz)),
				anna.change("POST", "/api/shares", "{\"quizId\":\"%s\"}".formatted(quiz)),
				anna.get("/api/practice?quizId=" + quiz))) {
			assertProblem(response, 409, "Conflict", "quiz_not_playable");
		}
	}

	/** Until they are shown, see M20-03 and M20-04. */
	@Test
	void aQuizWithPagesIsPlayedSharedAndPractisedByItsQuestions() {
		String quiz = quiz();
		added(quiz, page("Welcome"));
		added(quiz, QUESTION);
		added(quiz, page("Thanks"));

		var practice = json(anna.get("/api/practice?quizId=" + quiz), 200);
		assertThat(practice.path("questions")).hasSize(1);
		String share = json(anna.change("POST", "/api/shares", "{\"quizId\":\"%s\"}".formatted(quiz)), 201)
				.path("id").asString();
		assertThat(json(browser().get("/api/shares/" + share + "/board"), 200).path("questionCount").asInt())
				.isEqualTo(1);
		var run = json(browser().change("POST", "/api/shares/" + share + "/runs",
				"{\"joinId\":\"%s\",\"nickname\":\"Bo\",\"asAccount\":false}".formatted(UUID.randomUUID())), 201);
		var state = json(browser().send("GET", "/api/shares/" + share + "/run", null, "Game-Token",
				run.path("token").asString()), 200);
		assertThat(state.path("questionCount").asInt()).isEqualTo(1);
		assertThat(state.path("state").asString()).isEqualTo("PAGE");
		assertThat(state.path("questionNumber").asInt()).isZero();

		var game = host(anna, quiz);
		var bo = loggedIn("bo");
		String token = join(bo, game, "Bo");
		game.advance("LOBBY", 0);
		try (var player = LiveClient.subscribed(port(), token)) {
			// The page before the question comes first; PageLiveTest has the rest.
			assertThat(player.state().at("/page/design").toString()).contains("Welcome");
			game.leavePage(0, 1);
			var shown = player.state();
			assertThat(shown.path("questionCount").asInt()).isEqualTo(1);
			assertThat(shown.path("questionNumber").asInt()).isEqualTo(1);
			assertThat(shown.path("question").toString()).contains("\"field\"").doesNotContain("Welcome");
		}
		game.finish();
	}
}
