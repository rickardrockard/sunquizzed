package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.function.IntFunction;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.test.util.ReflectionTestUtils;

import tools.jackson.databind.JsonNode;

/** Sharing by a link, see "Sharing by a link" in {@code docs/contracts/alone.md}. */
class ShareApiTest extends AccountTest {

	private static final String CAPITAL = """
			{"rows":[[{"id":"a1","blocks":[{"id":"t","block":"text","text":"Which?"},{"id":"f","block":"field"}]}]],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}}]}""";

	private static final String TWO_FIELDS = """
			{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"},{"id":"g","block":"field"}]}]],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}},
			  {"id":"k2","do":"type","blocks":["g"],"right":{"texts":["Gothenburg"]}}]}""";

	private static final String CLUES = """
			{"rows":[[{"id":"a1","blocks":[{"id":"c2","block":"text","text":"SecondClue","step":2},
			  {"id":"f","block":"field"}]}]],
			 "stepPoints":[500],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}}]}""";

	private static final String UNJUDGED = """
			{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"}]}]],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":[]}}]}""";

	/** A text and a flag, which asks nothing here. */
	private static final String PAGE = """
			{"rows":[[{"id":"a1","blocks":[{"id":"t","block":"text","text":"%s"},
			  {"id":"g","block":"media","file":"%s"}]}]],"asks":[]}""";

	private static final String RIGHT = "{\"k1\":\"ztockholm\"}";
	private static final String WRONG = "{\"k1\":\"Oslo\"}";

	@Autowired
	ApplicationContext context;

	private Browser anna;

	@BeforeEach
	void logIn() {
		// Past the hour in which the starts of the tests before this count.
		pass(Duration.ofDays(6));
		anna = loggedIn("anna");
	}

	@AfterEach
	void removeFiles() {
		jdbc.sql("DELETE FROM share").update();
		jdbc.sql("DELETE FROM quiz").update();
		jdbc.sql("DELETE FROM media WHERE label = 'Song'").update();
	}

	private Browser loggedIn(String name) {
		var browser = browser();
		browser.logIn(name + "-" + UUID.randomUUID());
		return browser;
	}

	private String quiz(int reading, String... designs) {
		String id = json(anna.change("POST", "/api/quizzes", "{\"title\":\"Shared\"}"), 201).path("id").asString();
		for (int i = 0; i < designs.length; i++) {
			json(anna.change("POST", "/api/quizzes/" + id + "/questions?version=" + (i + 1), """
					{"id":"%s","timing":"limit","timeLimitSeconds":60,"readingTimeSeconds":%d,"maxPoints":1000,
					 "design":%s}""".formatted(UUID.randomUUID(), reading, designs[i])), 201);
		}
		return id;
	}

	/** Adds a page last, or before the question with this id. */
	private String page(String quiz, String text, String before) {
		String id = UUID.randomUUID().toString();
		int version = json(anna.get("/api/quizzes/" + quiz), 200).path("version").asInt();
		json(anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=" + version
				+ (before == null ? "" : "&before=" + before),
				"{\"id\":\"%s\",\"design\":%s}".formatted(id, PAGE.formatted(text, flag()))), 201);
		return id;
	}

	private String flag() {
		return json(anna.get("/api/flags"), 200).at("/flags/0/file").asString();
	}

	private String questionId(String quiz, int place) {
		return json(anna.get("/api/quizzes/" + quiz), 200).at("/questions/" + place + "/id").asString();
	}

	private HttpResponse<String> tryShare(String quiz) {
		return anna.change("POST", "/api/shares", "{\"quizId\":\"%s\"}".formatted(quiz));
	}

	private String share(String... designs) {
		return json(tryShare(quiz(0, designs)), 201).path("id").asString();
	}

	private static HttpResponse<String> tryStart(Browser browser, String share, UUID joinId, String nickname,
			boolean asAccount) {
		return browser.change("POST", "/api/shares/" + share + "/runs",
				"{\"joinId\":\"%s\",\"nickname\":\"%s\",\"asAccount\":%s}".formatted(joinId, nickname, asAccount));
	}

	private String start(String share, String nickname) {
		return json(tryStart(browser(), share, UUID.randomUUID(), nickname, false), 201).path("token").asString();
	}

	private HttpResponse<String> send(String method, String share, String path, String token, String body) {
		return browser().send(method, "/api/shares/" + share + path, body, "Game-Token", token);
	}

	private JsonNode state(String share, String token) {
		return json(send("GET", share, "/run", token, null), 200);
	}

	private HttpResponse<String> answer(String share, String token, int question, String answer) {
		return send("POST", share, "/run/answers", token,
				"{\"questionNumber\":%d,\"answer\":%s}".formatted(question, answer));
	}

	private HttpResponse<String> draft(String share, String token, String answer) {
		return send("PUT", share, "/run/draft", token, "{\"questionNumber\":1,\"answer\":%s}".formatted(answer));
	}

	private HttpResponse<String> advance(String share, String token, String state, int question, String more) {
		return send("POST", share, "/run/advance", token,
				"{\"state\":\"%s\",\"questionNumber\":%d%s}".formatted(state, question, more));
	}

	private JsonNode board(String share) {
		return json(browser().get("/api/shares/" + share + "/board"), 200);
	}

	private static void done(HttpResponse<String> response) {
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	private static <T> List<T> atOnce(int count, IntFunction<T> task) {
		try (var threads = Executors.newFixedThreadPool(count)) {
			return IntStream.range(0, count).mapToObj(i -> threads.submit(() -> task.apply(i))).toList().stream()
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
	}

	private int count(String sql) {
		return jdbc.sql(sql).query(Integer.class).single();
	}

	@Test
	void aGuestPlaysAShareToItsEndAndIsOnTheBoard() {
		String quiz = quiz(5, CAPITAL, CAPITAL);
		var made = json(tryShare(quiz), 201);
		// No PUBLIC_URL here: the page takes its own address.
		assertThat(json(anna.get("/api/shares"), 200).has("publicUrl")).isFalse();
		String share = made.path("id").asString();
		assertThat(made.path("title").asString()).isEqualTo("Shared");
		assertThat(made.path("changed").asBoolean()).isFalse();
		assertThat(made.path("open").asBoolean()).isTrue();

		String token = start(share, "Bo");
		var reading = state(share, token);
		assertThat(reading.path("state").asString()).isEqualTo("QUESTION_READING");
		assertThat(reading.at("/question/readingTimeLeftMillis").asInt()).isEqualTo(5000);
		assertProblem(answer(share, token, 1, RIGHT), 409, "Conflict", "question_closed");
		assertProblem(advance(share, token, "QUESTION_READING", 1, ""), 409, "Conflict", "game_moved_on");

		pass(Duration.ofSeconds(8));
		var open = send("GET", share, "/run", token, null);
		assertThat(open.body()).doesNotContain("Ztockholm", "\"right\"", "solution");
		assertThat(json(open, 200).at("/question/timeLeftMillis").asInt()).isEqualTo(57000);
		done(answer(share, token, 1, RIGHT));
		var closed = state(share, token);
		assertThat(closed.path("state").asString()).isEqualTo("QUESTION_CLOSED");
		assertThat(closed.at("/solution/k1").toString()).contains("Ztockholm");
		assertThat(closed.at("/result/points").asInt()).isEqualTo(1000);
		assertThat(closed.at("/me/points").asInt()).isEqualTo(1000);
		assertThat(closed.at("/me/rank").isMissingNode()).isTrue();

		done(advance(share, token, "QUESTION_CLOSED", 1, ""));
		assertProblem(advance(share, token, "QUESTION_CLOSED", 1, ""), 409, "Conflict", "game_moved_on");
		pass(Duration.ofSeconds(5));
		done(answer(share, token, 2, WRONG));
		assertThat(board(share).path("leaderboard")).isEmpty();
		done(advance(share, token, "QUESTION_CLOSED", 2, ""));

		var finished = state(share, token);
		assertThat(finished.path("state").asString()).isEqualTo("FINISHED");
		assertThat(finished.at("/me/rank").asInt()).isEqualTo(1);
		var board = json(send("GET", share, "/board", token, null), 200);
		assertThat(board.path("questionCount").asInt()).isEqualTo(2);
		assertThat(board.path("finished").asInt()).isEqualTo(1);
		assertThat(board.at("/leaderboard/0/nickname").asString()).isEqualTo("Bo");
		assertThat(board.at("/me/points").asInt()).isEqualTo(1000);
		assertThat(json(anna.get("/api/shares"), 200).at("/shares/0/finished").asInt()).isEqualTo(1);
		// Of a run nothing of an answer stays after its question.
		assertThat(count("SELECT count(*) FROM share_run WHERE answer IS NOT NULL OR result IS NOT NULL")).isZero();
	}

	@Test
	void aSharedQuizGivesPointsForEachAnswerAndByNumberRight() {
		String two = """
				{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"},{"id":"g","block":"field"}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}},
				   {"id":"k2","do":"type","blocks":["g"],"right":{"texts":["Oslo"]}%s}]%s}""";
		String quiz = quiz(0, two.formatted(",\"points\":30", ""));
		json(anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=2", """
				{"id":"%s","timing":"limit","timeLimitSeconds":60,"readingTimeSeconds":0,"maxPoints":9,
				 "design":%s}""".formatted(UUID.randomUUID(), two.formatted("", ",\"pointsByCount\":[4,9]"))), 201);
		String share = json(tryShare(quiz), 201).path("id").asString();
		String token = start(share, "Bo");
		String both = "{\"k1\":\"ztockholm\",\"k2\":\"oslo\"}";

		done(answer(share, token, 1, both));
		assertThat(state(share, token).at("/result/points").asInt()).isEqualTo(1030);
		assertThat(state(share, token).at("/question/design/asks/1/points").asInt()).isEqualTo(30);
		done(advance(share, token, "QUESTION_CLOSED", 1, ""));
		assertThat(state(share, token).at("/question/design/pointsByCount").toString()).isEqualTo("[4,9]");
		done(answer(share, token, 2, "{\"k2\":\"oslo\"}"));
		assertThat(state(share, token).at("/result/points").asInt()).isEqualTo(4);
		assertThat(state(share, token).at("/me/points").asInt()).isEqualTo(1034);
	}

	@Test
	void timeGoesOnWhileNoOneLooksAndTheDraftIsTheAnswer() {
		String share = share(TWO_FIELDS);
		String token = start(share, "Bo");
		done(draft(share, token, "{\"k1\":\"Ztockholm\"}"));
		assertThat(state(share, token).at("/draft/k1").asString()).isEqualTo("Ztockholm");

		pass(Duration.ofHours(1));
		var closed = state(share, token);

		assertThat(closed.path("state").asString()).isEqualTo("QUESTION_CLOSED");
		assertThat(closed.at("/result/points").asInt()).isEqualTo(1000);
		assertThat(closed.at("/result/right").asInt()).isEqualTo(1);
		assertThat(closed.at("/result/missed").asInt()).isEqualTo(1);
		assertProblem(draft(share, token, "{}"), 409, "Conflict", "already_answered");
		// The draft is the answer now.
		done(answer(share, token, 1, "{\"k1\":\"Ztockholm\"}"));
		assertProblem(answer(share, token, 1, WRONG), 409, "Conflict", "already_answered");
	}

	@Test
	void aRefusedRequestKeepsWhatTimeHasDone() {
		String share = share(CAPITAL);
		String token = start(share, "Bo");
		pass(Duration.ofMinutes(2));

		assertProblem(answer(share, token, 1, RIGHT), 409, "Conflict", "question_closed");

		assertThat(jdbc.sql("SELECT state FROM share_run").query(String.class).single())
				.isEqualTo("QUESTION_CLOSED");
	}

	@Test
	void draftsAreLimited() {
		String share = share(TWO_FIELDS);
		String token = start(share, "Bo");
		for (int i = 0; i < 3; i++) {
			done(draft(share, token, "{}"));
		}
		assertProblem(draft(share, token, "{}"), 429, "Too Many Requests", "too_many_attempts");
		pass(Duration.ofSeconds(5));
		done(draft(share, token, "{}"));
	}

	@Test
	void whatIsChosenInAQuestionWithOnePartCountsWhenItIsNotSent() {
		String share = share(CAPITAL, CAPITAL);
		String token = start(share, "Bo");
		done(draft(share, token, RIGHT));
		var open = state(share, token);
		assertThat(open.path("draft").toString()).isEqualTo(RIGHT);
		assertThat(open.has("fromDraft")).isFalse();

		pass(Duration.ofSeconds(61));
		var closed = state(share, token);

		assertThat(closed.path("answer").toString()).isEqualTo(RIGHT);
		assertThat(closed.path("fromDraft").asBoolean()).isTrue();
		assertThat(closed.at("/result/points").asInt()).isEqualTo(1000);
		assertProblem(draft(share, token, RIGHT), 409, "Conflict", "already_answered");
		done(answer(share, token, 1, RIGHT));

		done(advance(share, token, "QUESTION_CLOSED", 1, ""));
		assertThat(state(share, token).has("fromDraft")).isFalse();
		// Unchosen again, so that nothing is left to count.
		done(send("PUT", share, "/run/draft", token, "{\"questionNumber\":2,\"answer\":%s}".formatted(RIGHT)));
		done(send("PUT", share, "/run/draft", token, "{\"questionNumber\":2,\"answer\":{}}"));
		pass(Duration.ofSeconds(61));
		assertThat(state(share, token).has("answer")).isFalse();
		assertThat(state(share, token).has("fromDraft")).isFalse();
		assertProblem(send("PUT", share, "/run/draft", token, "{\"questionNumber\":2,\"answer\":{}}"), 409,
				"Conflict", "question_closed");
		done(advance(share, token, "QUESTION_CLOSED", 2, ""));
		assertThat(count("SELECT count(*) FROM share_run WHERE answer IS NOT NULL OR draft IS NOT NULL")).isZero();
	}

	/**
	 * Each run has a limit of its own: 200 players who change their choice three times at once, and
	 * once more five seconds later, are all served.
	 */
	@Test
	void twoHundredPlayersWhoChangeTheirChoiceAreNotRefused() {
		String share = share(CAPITAL);
		var guest = browser();
		guest.get("/api/account");
		String proof = guest.cookie("XSRF-TOKEN");
		// An address each, as the starts from one are limited.
		List<String> tokens = IntStream.range(0, 200)
				.mapToObj(i -> json(guest.send("POST", "/api/shares/" + share + "/runs",
						"{\"joinId\":\"%s\",\"nickname\":\"p%d\",\"asAccount\":false}".formatted(UUID.randomUUID(), i),
						"X-Forwarded-For", "10.1.%d.%d".formatted(i / 100, i % 100), "X-XSRF-TOKEN", proof), 201)
						.path("token")
						.asString())
				.toList();

		List<Integer> statuses = new ArrayList<>();
		for (int change = 0; change < 3; change++) {
			statuses.addAll(atOnce(200, i -> draft(share, tokens.get(i), RIGHT).statusCode()));
		}
		pass(Duration.ofSeconds(5));
		statuses.addAll(atOnce(200, i -> draft(share, tokens.get(i), WRONG).statusCode()));

		assertThat(statuses).hasSize(800).containsOnly(204);
		assertThat(count("SELECT count(*) FROM share_run WHERE draft->>'k1' = 'Oslo'")).isEqualTo(200);
	}

	@Test
	void thePlayerBringsTheCluesAndAnAnswerGetsThePointsOfItsStep() {
		String share = share(CLUES);
		String token = start(share, "Bo");
		var first = send("GET", share, "/run", token, null);
		assertThat(first.body()).doesNotContain("SecondClue");
		assertThat(json(first, 200).at("/question/stepCount").asInt()).isEqualTo(2);

		assertThat(advance(share, token, "QUESTION_OPEN", 1, "").statusCode()).isEqualTo(400);
		done(advance(share, token, "QUESTION_OPEN", 1, ",\"step\":1"));
		assertProblem(advance(share, token, "QUESTION_OPEN", 1, ",\"step\":1"), 409, "Conflict", "game_moved_on");
		assertThat(state(share, token).at("/question/maxPoints").asInt()).isEqualTo(500);
		done(answer(share, token, 1, RIGHT));

		assertThat(state(share, token).at("/result/points").asInt()).isEqualTo(500);
	}

	@Test
	void ofRequestsAtTheSameMomentOneCountsOnce() {
		String share = share(CAPITAL, CAPITAL);
		String token = start(share, "Bo");

		var same = atOnce(8, i -> answer(share, token, 1, RIGHT));
		assertThat(same).allSatisfy(ShareApiTest::done);
		assertThat(state(share, token).at("/me/points").asInt()).isEqualTo(1000);

		var onward = atOnce(8, i -> advance(share, token, "QUESTION_CLOSED", 1, "").statusCode());
		assertThat(onward).containsOnlyOnce(204).containsOnly(204, 409);

		var different = atOnce(8, i -> answer(share, token, 2, "{\"k1\":\"x" + i + "\"}").statusCode());
		assertThat(different).containsOnlyOnce(204).containsOnly(204, 409);
	}

	@Test
	void eachJoinIdAndAccountHasOneRunAndEachNicknameOnePlayer() {
		String share = share(CAPITAL);
		UUID joinId = UUID.randomUUID();
		var tokens = atOnce(8, i -> json(tryStart(browser(), share, joinId, "Bo", false), 201).path("token").asString());
		assertThat(tokens).containsOnly(tokens.getFirst());

		var same = atOnce(8, i -> tryStart(browser(), share, UUID.randomUUID(), "Åsa", false).statusCode());
		assertThat(same).containsOnlyOnce(201).containsOnly(201, 409);
		assertProblem(tryStart(browser(), share, UUID.randomUUID(), "bo", false), 409, "Conflict", "nickname_taken");

		assertProblem(tryStart(browser(), share, UUID.randomUUID(), "Cy", true), 401, "Unauthorized",
				"login_required");
		var carl = loggedIn("carl");
		var first = json(tryStart(carl, share, UUID.randomUUID(), "Carl", true), 201);
		// From another device, under another name.
		var again = json(tryStart(carl, share, UUID.randomUUID(), "Other", true), 201);
		assertThat(again).isEqualTo(first);
		assertThat(count("SELECT count(*) FROM share_run")).isEqualTo(3);
	}

	@Test
	void theLimitsHold() {
		String quiz = quiz(0, CAPITAL);
		var made = atOnce(24, i -> tryShare(quiz).statusCode());
		assertThat(made).filteredOn(status -> status == 201).hasSize(20);
		assertProblem(tryShare(quiz), 409, "Conflict", "too_many_shares");
		String share = json(anna.get("/api/shares"), 200).at("/shares/0/id").asString();

		var started = atOnce(32,
				i -> tryStart(browser(), share, UUID.randomUUID(), "p" + i, false).statusCode());
		assertThat(started).filteredOn(status -> status == 201).hasSize(30);
		assertThat(started).filteredOn(status -> status == 429).hasSize(2);
		pass(Duration.ofHours(1));
		start(share, "later");

		jdbc.sql("""
				INSERT INTO share_run (share_id, number, token, removed, question, state, step, since, scores, points,
					used_at)
				SELECT ?::uuid, 1000 + n, 'fill-' || n, n = 1, 1, 'QUESTION_OPEN', 1, now(), '[]', 0, now()
				FROM generate_series(1, 969) n""").param(share).update();
		assertProblem(tryStart(browser(), share, UUID.randomUUID(), "last", false), 409, "Conflict", "share_full");
	}

	@Test
	void aQuizWithAnAnswerThatNoOneCanJudgeIsNotShared() {
		var response = tryShare(quiz(0, CAPITAL, UNJUDGED));

		assertThat(response.statusCode()).as(response.body()).isEqualTo(409);
		assertThat(response.body()).contains("quiz_not_shareable", "/questions/1").doesNotContain("/questions/0");
	}

	@Test
	void aShareKeepsItsCopyAndItsOwnerOpensClosesAndDeletesIt() {
		String quiz = quiz(0, CAPITAL);
		String share = json(tryShare(quiz), 201).path("id").asString();
		String early = start(share, "Bo");
		var other = loggedIn("other");
		assertProblem(other.change("PATCH", "/api/shares/" + share, "{\"open\":false}"), 404, "Not Found",
				"share_not_found");
		assertProblem(other.change("DELETE", "/api/shares/" + share + "/runs/1", null), 404, "Not Found",
				"share_not_found");
		done(other.change("DELETE", "/api/shares/" + share, null));
		assertThat(json(other.get("/api/shares"), 200).path("shares")).isEmpty();

		var closed = json(anna.change("PATCH", "/api/shares/" + share, "{\"open\":false}"), 200);
		assertThat(closed.path("open").asBoolean()).isFalse();
		assertProblem(tryStart(browser(), share, UUID.randomUUID(), "Cy", false), 409, "Conflict", "share_closed");
		done(answer(share, early, 1, RIGHT));
		done(advance(share, early, "QUESTION_CLOSED", 1, ""));
		assertThat(board(share).path("open").asBoolean()).isFalse();
		assertThat(board(share).path("leaderboard")).hasSize(1);

		assertThat(Quizzes.rename(anna, quiz, 2, "Renamed").statusCode()).isEqualTo(200);
		var renamed = json(anna.get("/api/shares"), 200).at("/shares/0");
		assertThat(renamed.path("changed").asBoolean()).isTrue();
		assertThat(renamed.path("title").asString()).isEqualTo("Shared");
		done(anna.change("DELETE", "/api/quizzes/" + quiz + "?version=3", null));
		assertThat(json(anna.get("/api/shares"), 200).at("/shares/0/changed").asBoolean()).isTrue();

		done(anna.change("DELETE", "/api/shares/" + share + "/runs/1", null));
		assertThat(board(share).path("leaderboard")).isEmpty();
		assertProblem(send("GET", share, "/run", early, null), 403, "Forbidden", "player_removed");

		done(anna.change("DELETE", "/api/shares/" + share, null));
		assertProblem(browser().get("/api/shares/" + share + "/board"), 404, "Not Found", "share_not_found");
		assertProblem(browser().get("/api/shares/nothing/board"), 404, "Not Found", "share_not_found");
		assertProblem(send("GET", share, "/run", early, null), 404, "Not Found", "share_not_found");
		assertThat(count("SELECT count(*) FROM share_run")).isZero();
	}

	@Test
	void whoIsTakenOffTheBoardHasNoNewRun() {
		String share = share(CAPITAL);
		UUID joinId = UUID.randomUUID();
		json(tryStart(browser(), share, joinId, "Bo", false), 201);
		done(anna.change("DELETE", "/api/shares/" + share + "/runs/1", null));

		assertProblem(tryStart(browser(), share, joinId, "Bo", false), 403, "Forbidden", "player_removed");
	}

	@Test
	void aFileOfAShareStays() {
		String file = UUID.randomUUID() + ".mp3";
		String quiz = quiz(0);
		jdbc.sql("""
				INSERT INTO media (name, owner_id, label, bytes, created_at, ready)
				SELECT ?, owner_id, 'Song', 1, now(), true FROM quiz LIMIT 1""").param(file).update();
		json(anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=1", """
				{"id":"%s","timing":"limit","timeLimitSeconds":60,"readingTimeSeconds":0,"maxPoints":1000,"design":
				 {"rows":[[{"id":"a1","blocks":[{"id":"s","block":"media","file":"%s","kind":"sound"},
				  {"id":"f","block":"field"}]}]],
				  "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}}]}}"""
				.formatted(UUID.randomUUID(), file)), 201);
		String share = json(tryShare(quiz), 201).path("id").asString();
		done(anna.change("DELETE", "/api/quizzes/" + quiz + "?version=2", null));

		assertProblem(anna.change("DELETE", "/api/media/" + file, null), 409, "Conflict", "media_in_use");

		done(anna.change("DELETE", "/api/shares/" + share, null));
		done(anna.change("DELETE", "/api/media/" + file, null));
	}

	@Test
	void deletingAnAccountDeletesItsSharesAndLeavesItsRunsWithoutName() {
		String share = share(CAPITAL);
		var carl = loggedIn("carl");
		String token = json(tryStart(carl, share, UUID.randomUUID(), "Carl", true), 201).path("token").asString();
		done(answer(share, token, 1, RIGHT));
		done(advance(share, token, "QUESTION_CLOSED", 1, ""));

		done(carl.change("DELETE", "/api/account", null));

		var row = board(share).at("/leaderboard/0");
		assertThat(row.path("points").asInt()).isEqualTo(1000);
		assertThat(row.has("nickname")).isFalse();
		assertProblem(send("GET", share, "/run", token, null), 403, "Forbidden", "player_removed");

		done(anna.change("DELETE", "/api/account", null));
		assertThat(count("SELECT (SELECT count(*) FROM share) + (SELECT count(*) FROM share_run)")).isZero();
	}

	@Test
	void unfinishedRunsGoAfterThirtyDaysUnused() {
		String share = share(CAPITAL, CAPITAL);
		String finished = start(share, "Bo");
		for (int question = 1; question <= 2; question++) {
			done(answer(share, finished, question, RIGHT));
			done(advance(share, finished, "QUESTION_CLOSED", question, ""));
		}
		start(share, "Gone");
		String used = start(share, "Used");
		pass(Duration.ofDays(20));
		state(share, used);
		pass(Duration.ofDays(11));

		ReflectionTestUtils.invokeMethod(context.getBean("shareCleanup"), "removeUnused");

		assertThat(jdbc.sql("SELECT nickname FROM share_run ORDER BY number").query(String.class).list())
				.containsExactly("Bo", "Used");
	}

	private HttpResponse<String> onward(String share, String token, int question, int page) {
		return advance(share, token, "PAGE", question, ",\"page\":" + page);
	}

	private static void assertPage(JsonNode state, int question, int number, int count, String text) {
		assertThat(state.path("state").asString()).isEqualTo("PAGE");
		assertThat(state.path("questionNumber").asInt()).isEqualTo(question);
		assertThat(state.at("/page/number").asInt()).isEqualTo(number);
		assertThat(state.at("/page/count").asInt()).isEqualTo(count);
		assertThat(state.at("/page/playback").asString()).isEqualTo("players");
		assertThat(state.at("/page/design/rows/0/0/blocks/0/text").asString()).isEqualTo(text);
		for (String absent : List.of("question", "solution", "playing", "answer", "draft", "fromDraft", "result")) {
			assertThat(state.has(absent)).as(absent).isFalse();
		}
	}

	@Test
	void aRunGoesThroughThePagesFirstBetweenAndLast() {
		String quiz = quiz(5, CAPITAL, CAPITAL);
		String second = questionId(quiz, 1);
		page(quiz, "First", questionId(quiz, 0));
		page(quiz, "Middle", second);
		page(quiz, "Middle too", second);
		page(quiz, "Last", null);
		String share = json(tryShare(quiz), 201).path("id").asString();
		String token = start(share, "Bo");

		var first = state(share, token);
		assertPage(first, 0, 1, 1, "First");
		assertThat(first.path("questionCount").asInt()).isEqualTo(2);
		assertThat(first.has("nextPage")).isFalse();
		// The country of a flag is not told: the next question may ask for it.
		assertThat(first.at("/page/design/rows/0/0/blocks/1/kind").asString()).isEqualTo("flag");
		assertThat(first.at("/page/design").toString()).doesNotContain("\"country\"");
		assertProblem(answer(share, token, 0, RIGHT), 409, "Conflict", "question_closed");
		assertProblem(answer(share, token, 1, RIGHT), 409, "Conflict", "question_closed");
		assertProblem(send("PUT", share, "/run/draft", token, "{\"questionNumber\":0,\"answer\":{}}"), 409,
				"Conflict", "question_closed");
		assertProblem(draft(share, token, RIGHT), 409, "Conflict", "question_closed");
		assertThat(advance(share, token, "PAGE", 0, "").body()).contains("/page", "required");
		assertProblem(onward(share, token, 0, 2), 409, "Conflict", "game_moved_on");
		assertProblem(advance(share, token, "QUESTION_CLOSED", 0, ""), 409, "Conflict", "game_moved_on");

		// No time runs on a page, and the clock of the question starts at the press.
		pass(Duration.ofDays(5));
		assertPage(state(share, token), 0, 1, 1, "First");
		done(onward(share, token, 0, 1));
		assertProblem(onward(share, token, 0, 1), 409, "Conflict", "game_moved_on");
		var reading = state(share, token);
		assertThat(reading.path("state").asString()).isEqualTo("QUESTION_READING");
		assertThat(reading.at("/question/readingTimeLeftMillis").asInt()).isEqualTo(5000);
		assertThat(reading.has("page")).isFalse();
		pass(Duration.ofSeconds(5));
		assertThat(state(share, token).has("nextPage")).isFalse();
		done(answer(share, token, 1, RIGHT));
		assertThat(state(share, token).path("nextPage").asBoolean()).isTrue();
		done(advance(share, token, "QUESTION_CLOSED", 1, ""));

		var middle = state(share, token);
		assertPage(middle, 1, 1, 2, "Middle");
		assertThat(middle.path("nextPage").asBoolean()).isTrue();
		assertThat(middle.at("/me/points").asInt()).isEqualTo(1000);
		// The same answer again is taken, as between questions.
		done(answer(share, token, 1, RIGHT));
		assertProblem(answer(share, token, 1, WRONG), 409, "Conflict", "question_closed");
		assertProblem(draft(share, token, RIGHT), 409, "Conflict", "question_closed");
		done(onward(share, token, 1, 1));
		assertProblem(onward(share, token, 1, 1), 409, "Conflict", "game_moved_on");
		var more = state(share, token);
		assertPage(more, 1, 2, 2, "Middle too");
		assertThat(more.has("nextPage")).isFalse();
		done(onward(share, token, 1, 2));

		pass(Duration.ofSeconds(5));
		done(answer(share, token, 2, RIGHT));
		assertThat(state(share, token).path("nextPage").asBoolean()).isTrue();
		done(advance(share, token, "QUESTION_CLOSED", 2, ""));
		assertPage(state(share, token), 2, 1, 1, "Last");
		assertThat(board(share).path("leaderboard")).isEmpty();
		done(onward(share, token, 2, 1));

		var finished = state(share, token);
		assertThat(finished.path("state").asString()).isEqualTo("FINISHED");
		assertThat(finished.has("page")).isFalse();
		assertThat(finished.has("nextPage")).isFalse();
		assertThat(finished.at("/me/points").asInt()).isEqualTo(2000);
		assertProblem(onward(share, token, 2, 1), 409, "Conflict", "game_moved_on");
		assertThat(board(share).path("questionCount").asInt()).isEqualTo(2);
		assertThat(board(share).at("/leaderboard/0/points").asInt()).isEqualTo(2000);
		assertThat(count("SELECT count(*) FROM share_run WHERE answer IS NOT NULL OR result IS NOT NULL")).isZero();
	}

	@Test
	void ofPressesOnAPageAtTheSameMomentOneTakesOneStep() {
		String quiz = quiz(0, CAPITAL);
		page(quiz, "One", questionId(quiz, 0));
		page(quiz, "Two", questionId(quiz, 1));
		String share = json(tryShare(quiz), 201).path("id").asString();
		String token = start(share, "Bo");

		var presses = atOnce(8, i -> onward(share, token, 0, 1).statusCode());

		assertThat(presses).containsOnlyOnce(204).containsOnly(204, 409);
		assertPage(state(share, token), 0, 2, 2, "Two");
	}

	@Test
	void theFaultOfAQuizNamesThePlaceWithPagesCounted() {
		String quiz = quiz(0, CAPITAL, UNJUDGED, CAPITAL, UNJUDGED);
		page(quiz, "First", questionId(quiz, 0));
		// Now before the second question that cannot be judged.
		page(quiz, "Later", questionId(quiz, 4));

		var response = tryShare(quiz);

		assertThat(response.statusCode()).as(response.body()).isEqualTo(409);
		assertThat(response.body()).contains("\"/questions/2\"", "\"/questions/5\"")
				.doesNotContain("\"/questions/1\"", "\"/questions/3\"");
	}

	@Test
	void aFileOfAPageStaysWithItsShare() {
		String file = UUID.randomUUID() + ".mp3";
		String quiz = quiz(0, CAPITAL);
		jdbc.sql("""
				INSERT INTO media (name, owner_id, label, bytes, created_at, ready)
				SELECT ?, owner_id, 'Song', 1, now(), true FROM quiz LIMIT 1""").param(file).update();
		json(anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=2", """
				{"id":"%s","design":{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"media","file":"%s",
				 "kind":"sound"}]}]],"asks":[]}}""".formatted(UUID.randomUUID(), file)), 201);
		String share = json(tryShare(quiz), 201).path("id").asString();
		done(anna.change("DELETE", "/api/quizzes/" + quiz + "?version=3", null));

		assertProblem(anna.change("DELETE", "/api/media/" + file, null), 409, "Conflict", "media_in_use");

		done(anna.change("DELETE", "/api/shares/" + share, null));
		done(anna.change("DELETE", "/api/media/" + file, null));
	}

	/** Prints the sizes that ADR 0034 was built on. */
	@Test
	void aRunOfAHundredQuestionsIsSmall() {
		String quiz = quiz(0, CAPITAL);
		jdbc.sql("""
				INSERT INTO question (id, quiz_id, position, timing, time_limit_seconds,
						reading_time_seconds, max_points, design, format)
				SELECT gen_random_uuid(), quiz_id, n, timing, time_limit_seconds,
						reading_time_seconds, max_points, design, format
				FROM question CROSS JOIN generate_series(2, 100) n WHERE quiz_id = ?::uuid""").param(quiz).update();
		String share = json(tryShare(quiz), 201).path("id").asString();
		String token = start(share, "Bo");
		for (int question = 1; question <= 100; question++) {
			done(answer(share, token, question, RIGHT));
			done(advance(share, token, "QUESTION_CLOSED", question, ""));
		}

		assertThat(state(share, token).at("/me/points").asInt()).isEqualTo(100_000);
		int run = count("SELECT pg_column_size(r.*) FROM share_run r");
		int copy = count("SELECT pg_column_size(s.*) FROM share s");
		System.out.printf("A finished run of 100 questions: %d bytes; the share: %d bytes%n", run, copy);
		assertThat(run).isLessThan(5000);
	}
}
