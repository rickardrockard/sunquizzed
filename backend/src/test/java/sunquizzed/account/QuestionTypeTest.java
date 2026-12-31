package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import javax.sql.DataSource;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import sunquizzed.game.LiveClient;
import sunquizzed.media.Samples;
import tools.jackson.databind.JsonNode;

/** Question types made by hosts (ADR 0018), against a real PostgreSQL. */
class QuestionTypeTest extends AccountTest {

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

	private static final int MAX_TYPES = 50;

	private static final String PICK_ONE = "5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25";

	private static final String FIXED = """
			{"name":"%s","content":[{"block":"text"},{"block":"media"},{"block":"media"}],
			 "input":{"block":"choice","multiple":false,
			  "options":[{"id":"a","text":"Left"},{"id":"b","text":"Right"}]}}""";

	private static final String PLAIN = """
			{"name":"%s","content":[{"block":"text"}],"input":{"block":"choice","multiple":true,
			  "options":[{"id":"a","text":"Yes"},{"id":"b","text":"No"}]}}""";

	@Autowired
	private DataSource database;

	@BeforeEach
	void onlyBuiltInTypes() {
		jdbc.sql("DELETE FROM media_use").update();
		jdbc.sql("DELETE FROM media").update();
		jdbc.sql("DELETE FROM question_type WHERE NOT built_in").update();
		// The test clock starts before the built-in types were made.
		clock.advance(Duration.ofDays(6));
		keycloak.now = clock.instant();
	}

	/** A name of its own, as a test deletes the account and its user cannot come back. */
	private Browser loggedIn(String name) {
		var browser = browser();
		browser.logIn(name + "-" + UUID.randomUUID());
		return browser;
	}

	private static HttpResponse<String> make(Browser browser, String body) {
		return browser.change("POST", "/api/question-types", body);
	}

	private static HttpResponse<String> change(Browser browser, String id, String body) {
		return browser.change("PATCH", "/api/question-types/" + id, body);
	}

	private static List<JsonNode> types(Browser browser) {
		return json(browser.get("/api/question-types"), 200).path("questionTypes").valueStream().toList();
	}

	private static JsonNode type(Browser browser, String id) {
		return types(browser).stream()
				.filter(type -> type.path("id").asString().equals(id))
				.findFirst()
				.orElseThrow();
	}

	private long count() {
		return jdbc.sql("SELECT count(*) FROM question_type").query(Long.class).single();
	}

	@Test
	void theLayoutsOfOthersAreListedOnlyUpToASizeTheSmallestFirst() {
		var anna = browser();
		anna.logIn("anna");
		var bo = browser();
		bo.logIn("bo");
		int builtIn = json(anna.get("/api/question-types"), 200).path("questionTypes").size();
		// 40 of 200 kB each, and one small one, all another's; and a large one of Anna's own.
		for (int i = 0; i < 40; i++) {
			layout("bo", "Large " + i, 200_000);
		}
		layout("bo", "Small", 10);
		layout("anna", "Own", 300_000);

		var listed = json(anna.get("/api/question-types"), 200).path("questionTypes").valueStream()
				.map(type -> type.path("name").asString())
				.toList();

		assertThat(listed).contains("Own", "Small");
		assertThat(listed.stream().filter(name -> name.startsWith("Large"))).hasSize(20);
		assertThat(listed).hasSize(builtIn + 22);
	}

	/** A stored layout of about this many bytes. */
	private void layout(String owner, String name, int bytes) {
		jdbc.sql("""
				INSERT INTO question_type (id, name, design, design_key, format, created_at, owner_id)
				SELECT gen_random_uuid(), ?, jsonb_build_object('rows', jsonb_build_array(), 'more', repeat('x', ?)),
						gen_random_uuid()::text, 2, now(), id
				FROM account WHERE subject LIKE '%' || ?""")
				.params(name, bytes, owner)
				.update();
	}

	@Test
	void aMadeTypeIsListedLastForEveryHost() {
		var anna = loggedIn("anna");
		var bo = loggedIn("bo");
		int builtIn = types(anna).size();

		var made = json(make(anna, PLAIN.formatted("Yes or no")), 201);

		assertThat(made.path("own").asBoolean()).isTrue();
		assertThat(made.path("hidden").asBoolean()).isFalse();
		assertThat(made.path("scoring").path("block").asString()).isEqualTo("choice-match");
		assertThat(types(anna)).hasSize(builtIn + 1).last().isEqualTo(made);
		var seen = type(bo, made.path("id").asString());
		assertThat(seen.path("name").asString()).isEqualTo("Yes or no");
		assertThat(seen.path("own").asBoolean()).isFalse();
		assertThat(types(bo)).filteredOn(type -> type.path("own").asBoolean()).isEmpty();
	}

	@Test
	void anEqualCombinationGivesTheExistingType() {
		var anna = loggedIn("anna");
		var bo = loggedIn("bo");
		String id = json(make(anna, PLAIN.formatted("Yes or no")), 201).path("id").asString();
		long count = count();

		var again = json(make(bo, """
				{"input":{"options":[{"text":"Yes","id":"a"},{"text":"No","id":"b"}],"multiple":true,"block":"choice"},
				 "content":[{"block":"text"}],"name":"Another name"}"""), 200);

		assertThat(again.path("id").asString()).isEqualTo(id);
		assertThat(again.path("name").asString()).isEqualTo("Yes or no");
		assertThat(again.path("own").asBoolean()).isFalse();
		var builtIn = json(make(bo, """
				{"name":"Mine","content":[{"block":"text"}],"input":{"block":"choice","multiple":false}}"""), 200);
		assertThat(builtIn.path("id").asString()).isEqualTo(PICK_ONE);
		assertThat(builtIn.path("name").asString()).isEqualTo("Pick one");
		assertThat(count()).isEqualTo(count);
	}

	@Test
	void twoHostsWhoMakeTheSameTypeAtOnceGetOne() throws Exception {
		var anna = loggedIn("anna");
		var bo = loggedIn("bo");
		long count = count();

		// Another transaction is making the type, and then gives up: both requests wait for it.
		var answers = atOnce("""
				INSERT INTO question_type (id, name, blocks, format, created_at)
				VALUES (gen_random_uuid(), 'x', '{"content":[{"block":"text"}],
				 "input":{"block":"choice","multiple":true,"options":[{"id":"a","text":"Yes"},{"id":"b","text":"No"}]},
				 "scoring":{"block":"choice-match"}}', 1, now())""",
				() -> make(anna, PLAIN.formatted("Anna's")), () -> make(bo, PLAIN.formatted("Bo's")));

		assertThat(answers).extracting(HttpResponse::statusCode).containsExactlyInAnyOrder(201, 200);
		var first = json(answers.get(0), answers.get(0).statusCode());
		var second = json(answers.get(1), answers.get(1).statusCode());
		assertThat(second.path("id")).isEqualTo(first.path("id"));
		assertThat(second.path("name")).isEqualTo(first.path("name"));
		assertThat(count()).isEqualTo(count + 1);
	}

	@Test
	void makingAHiddenTypeShowsItUnderTheNewNameAndMaker() throws Exception {
		var anna = loggedIn("anna");
		var bo = loggedIn("bo");
		var cleo = loggedIn("cleo");
		String id = json(make(anna, PLAIN.formatted("Yes or no")), 201).path("id").asString();
		assertThat(json(change(anna, id, "{\"hidden\":true}"), 200).path("hidden").asBoolean()).isTrue();
		assertThat(type(bo, id).path("hidden").asBoolean()).isTrue();

		var shown = json(make(bo, PLAIN.formatted("Bo's name")), 200);

		assertThat(shown.path("id").asString()).isEqualTo(id);
		assertThat(shown.path("name").asString()).isEqualTo("Bo's name");
		assertThat(shown.path("hidden").asBoolean()).isFalse();
		assertThat(shown.path("own").asBoolean()).isTrue();
		assertThat(type(anna, id).path("own").asBoolean()).isFalse();
		assertProblem(change(anna, id, "{\"hidden\":true}"), 404, "Not Found", "question_type_not_found");

		// Two who make it at once: the first shows it, and the second finds it shown.
		assertThat(change(bo, id, "{\"hidden\":true}").statusCode()).isEqualTo(200);
		var answers = atOnce("SELECT id FROM question_type WHERE id = '%s' FOR UPDATE".formatted(id),
				() -> make(anna, PLAIN.formatted("Anna's name")), () -> make(cleo, PLAIN.formatted("Cleo's name")));
		var first = json(answers.get(0), 200);
		var second = json(answers.get(1), 200);
		assertThat(second.path("name")).isEqualTo(first.path("name"));
		assertThat(List.of(first.path("own").asBoolean(), second.path("own").asBoolean()))
				.containsExactlyInAnyOrder(true, false);
	}

	/** Sends both while another transaction holds what this statement locks, and then gives it up. */
	private List<HttpResponse<String>> atOnce(String lock, java.util.function.Supplier<HttpResponse<String>> one,
			java.util.function.Supplier<HttpResponse<String>> other) throws Exception {
		try (var threads = Executors.newVirtualThreadPerTaskExecutor();
				Connection connection = database.getConnection()) {
			connection.setAutoCommit(false);
			CompletableFuture<HttpResponse<String>> first;
			CompletableFuture<HttpResponse<String>> second;
			try {
				connection.createStatement().execute(lock);
				first = CompletableFuture.supplyAsync(one, threads);
				second = CompletableFuture.supplyAsync(other, threads);
				awaitWaiting(2);
			}
			finally {
				connection.rollback();
				connection.setAutoCommit(true);
			}
			return List.of(first.join(), second.join());
		}
	}

	/** A type that no other number gives. */
	private static String numbered(int number) {
		return PLAIN.formatted("Type " + number).replace("\"Yes\"", "\"Yes " + number + "\"");
	}

	@Test
	void anAccountHasOnlySoManyTypesHiddenOnesToo() {
		var anna = loggedIn("anna");
		var bo = loggedIn("bo");
		var ids = IntStream.range(0, MAX_TYPES)
				.mapToObj(i -> json(make(anna, numbered(i)), 201).path("id").asString())
				.toList();
		String bos = json(make(bo, numbered(100)), 201).path("id").asString();
		assertThat(change(anna, ids.get(0), "{\"hidden\":true}").statusCode()).isEqualTo(200);
		long count = count();

		assertProblem(make(anna, numbered(50)), 409, "Conflict", "too_many_question_types");
		// What adds nothing to hers: another's type as it is, and her own, hidden or not.
		assertThat(json(make(anna, numbered(100)), 200).path("id").asString()).isEqualTo(bos);
		assertThat(json(make(anna, numbered(1)), 200).path("id").asString()).isEqualTo(ids.get(1));
		assertThat(json(make(anna, numbered(0)), 200).path("hidden").asBoolean()).isFalse();
		// Showing another's hidden type would make it hers.
		assertThat(change(bo, bos, "{\"hidden\":true}").statusCode()).isEqualTo(200);
		assertProblem(make(anna, numbered(100)), 409, "Conflict", "too_many_question_types");
		assertThat(type(bo, bos).path("own").asBoolean()).isTrue();
		assertThat(count()).isEqualTo(count);
	}

	@Test
	void typesMadeAtOnceCannotTogetherPassTheLimit() {
		var anna = loggedIn("anna");
		for (int i = 0; i < MAX_TYPES - 3; i++) {
			assertThat(make(anna, numbered(i)).statusCode()).isEqualTo(201);
		}

		List<Integer> statuses;
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var answers = IntStream.range(100, 110)
					.mapToObj(i -> CompletableFuture.supplyAsync(() -> make(anna, numbered(i)), threads))
					.toList();
			statuses = answers.stream().map(answer -> answer.join().statusCode()).toList();
		}

		assertThat(statuses).filteredOn(status -> status == 201).hasSize(3);
		assertThat(statuses).filteredOn(status -> status == 409).hasSize(7);
	}

	@Test
	void onlyTheMakerRenamesAndHides() {
		var anna = loggedIn("anna");
		var bo = loggedIn("bo");
		String id = json(make(anna, PLAIN.formatted("Yes or no")), 201).path("id").asString();

		assertProblem(change(bo, id, "{\"name\":\"Bo's\"}"), 404, "Not Found", "question_type_not_found");
		assertProblem(change(bo, id, "{\"hidden\":true}"), 404, "Not Found", "question_type_not_found");
		for (var browser : List.of(anna, bo)) {
			assertProblem(change(browser, PICK_ONE, "{\"hidden\":true}"), 404, "Not Found",
					"question_type_not_found");
		}
		assertProblem(change(anna, UUID.randomUUID().toString(), "{\"hidden\":true}"), 404, "Not Found",
				"question_type_not_found");
		assertProblem(change(anna, "1", "{\"hidden\":true}"), 400, "Bad Request", "malformed_request");
		assertThat(type(anna, id).path("name").asString()).isEqualTo("Yes or no");
		assertThat(type(anna, PICK_ONE).path("hidden").asBoolean()).isFalse();

		var renamed = json(change(anna, id, "{\"name\":\"Ja eller nej\"}"), 200);
		assertThat(renamed.path("name").asString()).isEqualTo("Ja eller nej");
		assertThat(renamed.path("hidden").asBoolean()).isFalse();
		var both = json(change(anna, id, "{\"name\":\"N\",\"hidden\":true}"), 200);
		assertThat(both.path("name").asString()).isEqualTo("N");
		assertThat(both.path("hidden").asBoolean()).isTrue();
		var back = json(change(anna, id, "{\"hidden\":false}"), 200);
		assertThat(back.path("name").asString()).isEqualTo("N");
		assertThat(back.path("hidden").asBoolean()).isFalse();
	}

	@Test
	void requestsAreChecked() {
		var anna = loggedIn("anna");
		String id = json(make(anna, PLAIN.formatted("n".repeat(60))), 201).path("id").asString();
		long count = count();

		assertFaults(make(anna, "{}"), "/name required", "/content required", "/input required");
		assertFaults(make(anna, PLAIN.formatted("n".repeat(61))), "/name too_long");
		assertFaults(make(anna, PLAIN.formatted("  ")), "/name required");
		assertFaults(change(anna, id, "{}"), "/name required");
		assertFaults(change(anna, id, "{\"name\":\"\",\"hidden\":true}"), "/name required");
		assertProblem(change(anna, id, "{\"hidden\":\"true\"}"), 400, "Bad Request", "malformed_request");
		assertProblem(make(anna, "{\"name\":1}"), 400, "Bad Request", "malformed_request");
		assertProblem(make(browser(), PLAIN.formatted("Guest's")), 401, "Unauthorized", "login_required");
		assertProblem(browser().get("/api/question-types"), 401, "Unauthorized", "login_required");
		assertThat(count()).isEqualTo(count);
		assertThat(type(anna, id).path("hidden").asBoolean()).isFalse();
	}

	private static void assertFaults(HttpResponse<String> response, String... faults) {
		assertThat(json(response, 400).path("errors")
				.valueStream()
				.map(fault -> fault.path("pointer").asString() + " " + fault.path("code").asString()))
				.containsExactly(faults);
	}

	private String upload(Browser browser) {
		var request = browser.upload("/api/media", HttpRequest.BodyPublishers.ofByteArray(Samples.photo()));
		try {
			var response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
			return json(response, 201).path("file").asString();
		}
		catch (IOException | InterruptedException failure) {
			throw new IllegalStateException(failure);
		}
	}

	@Test
	void aQuizWithAMadeTypeIsSavedPlayedAndInTheHistoryAlsoWithoutItsMaker() throws Exception {
		var anna = loggedIn("anna");
		var bo = loggedIn("bo");
		String type = json(make(anna, FIXED.formatted("Which picture?")), 201).path("id").asString();
		String left = upload(bo);
		String right = upload(bo);
		String quiz = json(bo.change("POST", "/api/quizzes", "{\"title\":\"Pictures\"}"), 201).path("id").asString();
		String question = """
				{"id":"%s","typeId":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":1000,
				 "content":[{"text":"Older?"},{"file":"%s"},{"file":"%s"}],
				 "input":{},"scoring":{"correct":["b"]}}""".formatted(UUID.randomUUID(), type, left, right);

		// The files are checked one by one: these are Bo's, not Anna's.
		String annas = json(anna.change("POST", "/api/quizzes", "{\"title\":\"Other\"}"), 201).path("id").asString();
		assertFaults(anna.change("POST", "/api/quizzes/" + annas + "/questions?version=1", question),
				"/content/1/file unknown", "/content/2/file unknown");

		var saved = json(bo.change("POST", "/api/quizzes/" + quiz + "/questions?version=1", question), 201)
				.at("/questions/0");
		assertThat(change(anna, type, "{\"hidden\":true}").statusCode()).isEqualTo(200);
		// Hidden, it is no longer to be chosen by others, but a question that has it keeps it.
		assertFaults(bo.change("POST", "/api/quizzes/" + quiz + "/questions?version=2",
				question.replaceFirst("\"id\":\"[^\"]+\"", "\"id\":\"" + UUID.randomUUID() + "\"")),
				"/typeId unknown");
		assertThat(bo.change("PUT",
				"/api/quizzes/" + quiz + "/questions/" + saved.path("id").asString() + "?version=2", question)
				.statusCode()).isEqualTo(200);
		assertThat(anna.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
		var left1 = type(bo, type);
		assertThat(left1.path("own").asBoolean()).isFalse();
		assertThat(left1.path("hidden").asBoolean()).isTrue();
		assertThat(left1.path("name").asString()).isEqualTo("Which picture?");
		assertThat(jdbc.sql("SELECT owner_id FROM question_type WHERE id = ?::uuid")
				.param(type)
				.query((row, number) -> String.valueOf(row.getString(1)))
				.single()).isEqualTo("null");
		assertProblem(change(bo, type, "{\"hidden\":false}"), 404, "Not Found", "question_type_not_found");

		assertThat(saved.at("/content/1/file").asString()).isEqualTo(left);
		assertThat(saved.at("/content/1/width").asInt()).isEqualTo(40);
		assertThat(saved.at("/content/2/file").asString()).isEqualTo(right);
		assertThat(saved.at("/content/2/height").asInt()).isEqualTo(30);
		for (String file : List.of(left, right)) {
			assertProblem(bo.change("DELETE", "/api/media/" + file, null), 409, "Conflict", "media_in_use");
		}

		var game = host(bo, quiz);
		var cleo = loggedIn("cleo");
		String token = join(cleo, game, "Cleo");
		game.advance("LOBBY", 0);
		try (var live = LiveClient.subscribed(port(), token)) {
			var shown = live.state().path("question");
			assertThat(shown.at("/content/1/file").asString()).isEqualTo(left);
			assertThat(shown.at("/content/2/file").asString()).isEqualTo(right);
			assertThat(shown.at("/input/options/1/text").asString()).isEqualTo("Right");
		}
		pass(Duration.ofSeconds(1));
		Player.answer(cleo, game, token, 1, "b");
		game.finish();

		var played = awaitPlayed(cleo);
		var detail = json(cleo.get("/api/results/played/" + played.path("gameId").asString()), 200);
		assertThat(detail.at("/questions/0/input/options/1/text").asString()).isEqualTo("Right");
		assertThat(detail.at("/questions/0/content/1/file").asString()).isEqualTo(left);
		assertThat(detail.at("/questions/0/content/2/file").asString()).isEqualTo(right);
		assertThat(played.path("points").asInt()).isPositive();
	}

	private JsonNode awaitPlayed(Browser browser) throws InterruptedException {
		long until = System.nanoTime() + Duration.ofSeconds(15).toNanos();
		while (true) {
			var games = json(browser.get("/api/results/played"), 200).path("games");
			if (!games.isEmpty()) {
				return games.get(0);
			}
			assertThat(System.nanoTime()).as("saved in time").isLessThan(until);
			Thread.sleep(20);
		}
	}
}
