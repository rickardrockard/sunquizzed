package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.answer;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.create;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.account.Quizzes.question;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.stream.IntStream;

import javax.sql.DataSource;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import sunquizzed.game.LiveClient;
import sunquizzed.questiontype.Timing;
import sunquizzed.result.FinishedGame;
import sunquizzed.result.GameResults;
import tools.jackson.databind.JsonNode;

/** Saving finished games, reading the history, and what deletions do to it (ADR 0010). */
@ExtendWith(OutputCaptureExtension.class)
class SavedResultsTest extends AccountTest {

	@Autowired
	GameResults results;

	@Autowired
	DataSource database;

	private Browser.User user(String name) {
		return Browser.User.of(name + "-" + UUID.randomUUID());
	}

	private Browser loggedIn(Browser.User user) {
		var browser = browser();
		var response = browser.returnWith(browser.callback(browser.startLogin(), user));
		assertThat(response.headers().firstValue("location")).hasValue("/");
		return browser;
	}

	private Browser loggedIn(String name) {
		return loggedIn(user(name));
	}

	private long count(String table) {
		return jdbc.sql("SELECT count(*) FROM " + table).query(Long.class).single();
	}

	private UUID accountOf(Browser.User user) {
		return jdbc.sql("SELECT id FROM account WHERE subject = ?").param(user.subject()).query(UUID.class).single();
	}

	private static void await(BooleanSupplier done) {
		long until = System.nanoTime() + Duration.ofSeconds(15).toNanos();
		while (!done.getAsBoolean()) {
			assertThat(System.nanoTime()).as("saved in time").isLessThan(until);
			try {
				Thread.sleep(20);
			}
			catch (InterruptedException interrupted) {
				throw new IllegalStateException(interrupted);
			}
		}
	}

	private void awaitSaved(long games) {
		await(() -> count("game") == games);
	}

	private static JsonNode played(Browser browser) {
		return json(browser.get("/api/results/played"), 200).path("games");
	}

	private static JsonNode hosted(Browser browser) {
		return json(browser.get("/api/results/hosted"), 200).path("games");
	}

	private static JsonNode hostedPlayers(Browser browser, JsonNode game) {
		return json(browser.get("/api/results/hosted/" + game.path("gameId").asString()), 200).path("players");
	}

	/** A game of two questions, of which the host's quiz has both with "a" correct. */
	private Player.Hosted game(Browser owner) {
		var quiz = create(owner, "Capitals");
		json(owner.change("POST", "/api/quizzes/" + quiz.id() + "/questions?version=2",
				question(UUID.randomUUID().toString())), 201);
		return host(owner, quiz.id());
	}

	/** The first question is answered right by the first, wrong by the second, and the game ends. */
	private void playOne(Player.Hosted game, Browser first, String firstToken, Browser second, String secondToken) {
		game.advance("LOBBY", 0);
		answer(first, game, firstToken, 1, "a");
		answer(second, game, secondToken, 1, "b");
		game.finish();
	}

	@Test
	void aFinishedGameIsInTheHistoryOfItsPlayersAndItsHost() {
		var owner = loggedIn("host");
		var game = game(owner);
		var bo = loggedIn("bo");
		var guest = browser();
		String boToken = join(bo, game, "Bo");
		String guestToken = join(guest, game, "Guest");
		game.advance("LOBBY", 0);
		answer(bo, game, boToken, 1, "a");
		answer(guest, game, guestToken, 1, "b");
		game.advance("QUESTION_CLOSED", 1);
		game.advance("LEADERBOARD", 1);
		answer(bo, game, boToken, 2, "b");
		pass(Duration.ofSeconds(30));
		await(() -> {
			try (var live = LiveClient.subscribed(port(), game.token())) {
				return live.state().path("state").asString().equals("QUESTION_CLOSED");
			}
			catch (Exception failure) {
				throw new IllegalStateException(failure);
			}
		});
		assertThat(count("game")).isZero();
		game.advance("QUESTION_CLOSED", 2);
		awaitSaved(1);

		JsonNode mine = played(bo).get(0);
		assertThat(mine.path("quizTitle").asString()).isEqualTo("Capitals");
		assertThat(Instant.parse(mine.path("finishedAt").asString())).isEqualTo(clock.instant());
		assertThat(mine.path("place").asInt()).isOne();
		assertThat(mine.path("points").asInt()).isEqualTo(1000);
		assertThat(mine.path("playerCount").asInt()).isEqualTo(2);
		assertThat(mine.path("correct").asInt()).isOne();
		assertThat(mine.path("questionsPlayed").asInt()).isEqualTo(2);
		assertThat(mine.path("questionCount").asInt()).isEqualTo(2);

		JsonNode detail = json(bo.get("/api/results/played/" + mine.path("gameId").asString()), 200);
		JsonNode first = detail.path("questions").get(0);
		assertThat(first.at("/design/rows/0/0/blocks/0/text").asString()).isEqualTo("?");
		assertThat(first.at("/design/rows/1/0/blocks")).hasSize(2);
		assertThat(first.path("solution").path("k1").get(0).asString()).isEqualTo("a");
		assertThat(first.path("answer").path("k1").get(0).asString()).isEqualTo("a");
		assertThat(first.path("share").asDouble()).isEqualTo(1);
		assertThat(first.path("points").asInt()).isEqualTo(1000);
		assertThat(detail.path("questions").get(1).path("share").asDouble()).isZero();

		JsonNode theirs = hosted(owner).get(0);
		assertThat(theirs.path("quizTitle").asString()).isEqualTo("Capitals");
		assertThat(theirs.path("playerCount").asInt()).isEqualTo(2);
		JsonNode players = hostedPlayers(owner, theirs);
		assertThat(players.valueStream().map(p -> p.path("nickname").asString())).containsExactly("Bo", "Guest");
		assertThat(players.valueStream().map(p -> p.path("place").asInt())).containsExactly(1, 2);
		assertThat(players.get(0).has("you")).isFalse();
		assertThat(played(owner)).isEmpty();
		assertThat(hosted(bo)).isEmpty();
	}

	@Test
	void nobodyElseReadsAGame() {
		var owner = loggedIn("host");
		var game = game(owner);
		var bo = loggedIn("bo");
		var guest = browser();
		playOne(game, bo, join(bo, game, "Bo"), guest, join(guest, game, "Guest"));
		awaitSaved(1);
		String id = hosted(owner).get(0).path("gameId").asString();
		var other = loggedIn("other");

		assertThat(played(other)).isEmpty();
		assertThat(hosted(other)).isEmpty();
		for (var browser : List.of(other, owner)) {
			assertProblem(browser.get("/api/results/played/" + id), 404, "Not Found", "result_not_found");
			assertProblem(browser.get("/api/results/played?before=" + id), 404, "Not Found", "result_not_found");
		}
		for (var browser : List.of(other, bo)) {
			assertProblem(browser.get("/api/results/hosted/" + id), 404, "Not Found", "result_not_found");
			assertProblem(browser.get("/api/results/hosted?before=" + id), 404, "Not Found", "result_not_found");
		}
		for (String path : new String[] { "/api/results/played", "/api/results/hosted", "/api/results/played/" + id,
				"/api/results/hosted/" + id }) {
			assertProblem(browser().get(path), 401, "Unauthorized", "login_required");
		}
		assertProblem(bo.get("/api/results/played/1"), 400, "Bad Request", "malformed_request");
		assertProblem(bo.get("/api/results/played?before=1"), 400, "Bad Request", "malformed_request");
	}

	private static void closeAQuestionAndFinish(Player.Hosted game) {
		game.advance("LOBBY", 0);
		game.advance("QUESTION_OPEN", 1);
		game.finish();
	}

	@Test
	void oneCopyOfAQuizPerVersionStaysAfterTheQuizIsDeleted() {
		var owner = loggedIn("host");
		var quiz = create(owner, "Capitals");
		var guest = browser();
		for (int i = 0; i < 2; i++) {
			var game = host(owner, quiz.id());
			join(guest, game, "Guest");
			pass(Duration.ofSeconds(1));
			closeAQuestionAndFinish(game);
		}
		awaitSaved(2);
		assertThat(count("played_quiz")).isOne();

		assertThat(Quizzes.rename(owner, quiz.id(), 2, "Renamed").statusCode()).isEqualTo(200);
		var game = host(owner, quiz.id());
		// Deleted while the game runs: it has its own copy.
		assertThat(owner.change("DELETE", "/api/quizzes/" + quiz.id() + "?version=3", null).statusCode())
				.isEqualTo(204);
		pass(Duration.ofSeconds(1));
		// Nobody joined, so the question cannot close by itself: someone does.
		join(guest, game, "Guest");
		closeAQuestionAndFinish(game);
		awaitSaved(3);

		assertThat(count("played_quiz")).isEqualTo(2);
		assertThat(hosted(owner).valueStream().map(each -> each.path("quizTitle").asString()))
				.containsExactly("Renamed", "Capitals", "Capitals");
	}

	@Test
	void anUnfinishedGameIsSavedWhenRemoved() {
		var owner = loggedIn("host");
		var quiz = create(owner, "Capitals");
		var guest = browser();
		var game = host(owner, quiz.id());
		String token = join(guest, game, "Guest");
		game.advance("LOBBY", 0);
		answer(guest, game, token, 1, "a");

		// The host never connected, so the game goes.
		pass(Duration.ofMinutes(30));

		awaitSaved(1);
		assertThat(jdbc.sql("SELECT questions_closed FROM game").query(Integer.class).single()).isOne();
		assertThat(count("game_result")).isOne();
	}

	/** As the live state does, not as null. */
	@Test
	void aQuestionWithoutAnAnswerHasNoneInTheHistory() {
		var owner = loggedIn("host");
		var game = game(owner);
		var bo = loggedIn("bo");
		join(bo, game, "Bo");
		closeAQuestionAndFinish(game);
		awaitSaved(1);

		String id = played(bo).get(0).path("gameId").asString();
		JsonNode question = json(bo.get("/api/results/played/" + id), 200).path("questions").get(0);

		assertThat(question.has("answer")).isFalse();
		assertThat(question.path("share").asDouble()).isZero();
		assertThat(question.has("points")).isTrue();
	}

	/** An answer of an older game has none of its own, and gets the question's. */
	@Test
	void theHistoryTellsWhatEachAnswerCouldGive() {
		var user = user("host");
		var browser = loggedIn(user);
		var question = new FinishedGame.Question(1000, Timing.LIMIT, 20, tools.jackson.databind.json.JsonMapper.builder().build().readTree("""
				{"rows":[[{"id":"x","blocks":[{"id":"f","block":"field"}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":[]}}]}"""));
		var answers = List.of(new FinishedGame.Answered(1, null, 1.0, 600, null, null, 600),
				new FinishedGame.Answered(2, null, 1.0, 600));
		var game = new FinishedGame(UUID.randomUUID(), UUID.randomUUID(), 1, "Q", List.of(question, question),
				accountOf(user), clock.instant(), 2,
				List.of(new FinishedGame.Player(accountOf(user), "n", 1, 1200, answers)));

		results.save(game);
		awaitSaved(1);

		JsonNode questions = json(browser.get("/api/results/played/" + game.id()), 200).path("questions");
		assertThat(questions.get(0).path("maxPoints").asInt()).isEqualTo(600);
		assertThat(questions.get(1).path("maxPoints").asInt()).isEqualTo(1000);
	}

	@Test
	void savingDoesNotWaitForTheDatabaseOnTheCallingThread() throws Exception {
		var user = user("host");
		loggedIn(user);
		var game = finished(accountOf(user), clock.instant(), accountOf(user));
		// The lock that a deletion takes: whoever saves now waits.
		try (var deletion = database.getConnection(); var statement = deletion.createStatement()) {
			deletion.setAutoCommit(false);
			statement.execute("SELECT pg_advisory_xact_lock(3, 0)");
			try {
				CompletableFuture.runAsync(() -> results.save(game)).get(2, TimeUnit.SECONDS);
				assertThat(count("game")).isZero();
			}
			finally {
				deletion.rollback();
			}
		}
		awaitSaved(1);
	}

	@Test
	void theCleanUpBetweenTestsWaitsForResultsBeingSaved() throws Exception {
		var user = user("host");
		loggedIn(user);
		var game = finished(accountOf(user), clock.instant(), accountOf(user));
		try (var threads = Executors.newSingleThreadExecutor()) {
			Future<?> cleanUp;
			try (var deletion = database.getConnection(); var statement = deletion.createStatement()) {
				deletion.setAutoCommit(false);
				// Keeps the saving under way, with its account held.
				statement.execute("SELECT pg_advisory_xact_lock(3, 0)");
				results.save(game);
				awaitWaiting(1);
				cleanUp = threads.submit(this::start);
				awaitWaiting(2);
				deletion.rollback();
			}
			cleanUp.get(10, TimeUnit.SECONDS);
		}

		assertThat(count("game") + count("played_quiz") + count("account")).isZero();
	}

	@Test
	void aGameWhoseAccountsAreAllGoneIsNotStored(CapturedOutput log) {
		var user = user("host");
		loggedIn(user);
		var orphan = finished(UUID.randomUUID(), clock.instant(), UUID.randomUUID());

		results.save(orphan);
		// Saved in turn, so the one before it has been dealt with.
		results.save(finished(accountOf(user), clock.instant(), accountOf(user)));

		awaitSaved(1);
		assertThat(jdbc.sql("SELECT id FROM game").query(UUID.class).single()).isNotEqualTo(orphan.id());
		assertThat(count("played_quiz")).isOne();
		assertThat(log.getOut()).doesNotContain("Could not save the results of game " + orphan.id());
	}

	/** Also the same game again, as a retry whose first try did commit: it must not fail for ever. */
	@Test
	void savingAGameTwiceHasNoEffect(CapturedOutput log) {
		var user = user("host");
		loggedIn(user);
		var game = finished(accountOf(user), clock.instant(), accountOf(user));

		results.save(game);
		awaitSaved(1);
		results.save(game);
		results.save(finished(accountOf(user), clock.instant(), accountOf(user)));

		awaitSaved(2);
		assertThat(count("game_result")).isEqualTo(2);
		assertThat(log.getOut()).doesNotContain("Could not save the results of game " + game.id());
	}

	/** A game of one player, without any question, of a quiz of its own. */
	private static FinishedGame finished(UUID host, Instant at, UUID player) {
		return new FinishedGame(UUID.randomUUID(), UUID.randomUUID(), 1, "Q", List.of(), host, at, 0,
				List.of(new FinishedGame.Player(player, "n", 1, 0, List.of())));
	}

	@Test
	void aLongHistoryComesInPagesTheLatestFirst() {
		var user = user("host");
		var browser = loggedIn(user);
		UUID account = accountOf(user);
		// Pairs of the same instant, so that a page also ends between two of them.
		var games = IntStream.range(0, 45)
				.mapToObj(i -> finished(account, Instant.parse("2026-01-01T00:00:00Z").plusSeconds(i / 2), account))
				.toList();
		games.forEach(results::save);
		awaitSaved(45);

		for (String list : new String[] { "played", "hosted" }) {
			var ids = new ArrayList<String>();
			var times = new ArrayList<Instant>();
			var sizes = new ArrayList<Integer>();
			String next = null;
			do {
				JsonNode page = json(browser.get("/api/results/" + list + (next == null ? "" : "?before=" + next)), 200);
				page.path("games").forEach(game -> {
					ids.add(game.path("gameId").asString());
					times.add(Instant.parse(game.path("finishedAt").asString()));
				});
				sizes.add(page.path("games").size());
				next = page.has("next") ? page.path("next").asString() : null;
			}
			while (next != null);

			assertThat(sizes).containsExactly(20, 20, 5);
			assertThat(ids).doesNotHaveDuplicates().hasSize(45);
			assertThat(times).isSortedAccordingTo(java.util.Comparator.reverseOrder());
		}
	}

	@Test
	void withTheDatabaseDownPlayersSeeTheEndAndSavingIsTriedEvery30Seconds(CapturedOutput log) throws Exception {
		var owner = loggedIn("host");
		var game = game(owner);
		var guest = browser();
		String token = join(guest, game, "Guest");
		game.advance("LOBBY", 0);
		answer(guest, game, token, 1, "a");
		var docker = postgres.getDockerClient();
		try (var live = LiveClient.subscribed(port(), token)) {
			// Pooled connections that have been idle are checked before use, so that the loss shows within
			// seconds rather than at the socket's timeout of 30 s.
			Thread.sleep(1000);
			docker.pauseContainerCmd(postgres.getContainerId()).exec();
			try {
				game.finish();

				assertThat(live.stateWhere(state -> state.path("state").asString().equals("FINISHED"))
						.path("me")
						.path("points")
						.asInt()).isEqualTo(1000);
				await(() -> log.getOut().contains("Could not save the results of game"));
			}
			finally {
				docker.unpauseContainerCmd(postgres.getContainerId()).exec();
			}
		}

		pass(Duration.ofSeconds(29));
		// Longer than the saver takes to look again.
		Thread.sleep(2500);
		assertThat(count("game")).isZero();

		pass(Duration.ofSeconds(1));
		awaitSaved(1);
		// Written after the commit, so the row can be seen first.
		await(() -> log.getOut().contains("Saved the results of game"));
	}

	@Test
	void aDeletedPlayerKeepsPlaceAndPointsForTheHostOnly() {
		var owner = loggedIn("host");
		var game = game(owner);
		var bo = loggedIn("bo");
		var guest = browser();
		playOne(game, bo, join(bo, game, "Bo"), guest, join(guest, game, "Guest"));
		awaitSaved(1);

		assertThat(bo.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);

		JsonNode players = hostedPlayers(owner, hosted(owner).get(0));
		assertThat(players.get(0).has("nickname")).isFalse();
		assertThat(players.get(0).path("points").asInt()).isEqualTo(1000);
		assertThat(players.get(0).path("place").asInt()).isOne();
		assertThat(players.get(1).path("nickname").asString()).isEqualTo("Guest");
		assertThat(jdbc.sql("SELECT count(*) FROM game_result WHERE account_id IS NOT NULL OR (nickname IS NULL "
				+ "AND answers IS NOT NULL)").query(Long.class).single()).isZero();
	}

	@Test
	void aDeletedHostsGamesStayForPlayersWithAccountsWithoutTheGuests() {
		var owner = loggedIn("host");
		var bo = loggedIn("bo");
		var guest = browser();
		var shared = game(owner);
		playOne(shared, bo, join(bo, shared, "Bo"), guest, join(guest, shared, "Guest"));
		var alone = game(owner);
		var other = browser();
		playOne(alone, guest, join(guest, alone, "Guest"), other, join(other, alone, "Other"));
		awaitSaved(2);
		assertThat(count("played_quiz")).isEqualTo(2);

		// The results do not wait for Keycloak, which may be down (ADR 0022).
		keycloak.deleteStatus = 500;
		assertThat(owner.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);

		assertThat(count("game")).isOne();
		assertThat(count("played_quiz")).isOne();
		assertThat(count("quiz")).isZero();
		assertThat(jdbc.sql("SELECT concat(coalesce(nickname, '-'), ' ', answers IS NOT NULL) FROM game_result "
				+ "ORDER BY number").query(String.class).list()).containsExactly("Bo t", "- f");
		JsonNode mine = played(bo).get(0);
		assertThat(mine.path("quizTitle").asString()).isEqualTo("Capitals");
		assertThat(mine.path("playerCount").asInt()).isEqualTo(2);

		// The last account of the game.
		assertThat(bo.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
		assertThat(count("game") + count("game_result") + count("played_quiz")).isZero();
	}

	@Test
	void aGameThatOutlivesAccountsIsSavedWithoutThem() {
		var owner = loggedIn("host");
		var cy = loggedIn("cy");
		var bo = loggedIn("bo");
		var game = game(owner);
		var guest = browser();
		String boToken = join(bo, game, "Bo");
		String cyToken = join(cy, game, "Cy");
		String guestToken = join(guest, game, "Guest");
		game.advance("LOBBY", 0);
		answer(bo, game, boToken, 1, "a");
		answer(cy, game, cyToken, 1, "a");
		answer(guest, game, guestToken, 1, "b");

		assertThat(owner.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
		assertThat(cy.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
		new Player.Hosted(browser(), game.pin(), game.token()).finish();
		awaitSaved(1);

		assertThat(jdbc.sql("SELECT host_id IS NULL FROM game").query(Boolean.class).single()).isTrue();
		assertThat(jdbc.sql("SELECT concat_ws(' ', account_id IS NOT NULL, coalesce(nickname, '-'), points, "
				+ "answers IS NOT NULL) FROM game_result ORDER BY number").query(String.class).list())
				.containsExactly("t Bo 1000 t", "f - 1000 f", "f - 0 f");
	}

	@Test
	void aGameThatEndsWhileItsHostIsBeingDeletedIsSavedAfterwards(CapturedOutput log) throws Exception {
		var user = user("host");
		var owner = loggedIn(user);
		var account = accountOf(user);
		var bo = user("bo");
		loggedIn(bo);
		var game = finished(account, clock.instant(), accountOf(bo));
		try (var threads = Executors.newSingleThreadExecutor()) {
			Future<HttpResponse<String>> deletion;
			try (var connection = database.getConnection(); var statement = connection.createStatement()) {
				connection.setAutoCommit(false);
				// The lock of a saving under way: the deletion waits for it, holding the account.
				statement.execute("SELECT pg_advisory_xact_lock_shared(3, 0)");
				deletion = threads.submit(() -> owner.change("DELETE", "/api/account", null));
				awaitWaiting(1);
				results.save(game);
				await(() -> log.getOut().contains("Could not save the results of game " + game.id()));
				connection.rollback();
			}
			assertThat(deletion.get(10, TimeUnit.SECONDS).statusCode()).isEqualTo(204);
		}

		assertThat(count("game")).isZero();
		pass(Duration.ofSeconds(30));

		awaitSaved(1);
		assertThat(jdbc.sql("SELECT host_id IS NULL FROM game").query(Boolean.class).single()).isTrue();
	}

	private static JsonNode hostedQuestions(Browser browser) {
		String id = hosted(browser).get(0).path("gameId").asString();
		return json(browser.get("/api/results/hosted/" + id), 200).path("questions");
	}

	@Test
	void theHostSeesHowEachQuestionWent() {
		var owner = loggedIn("host");
		var game = game(owner);
		var bo = loggedIn("bo");
		var guest = browser();
		String boToken = join(bo, game, "Bo");
		String guestToken = join(guest, game, "Guest");
		game.advance("LOBBY", 0);
		answer(bo, game, boToken, 1, "a");
		answer(guest, game, guestToken, 1, "b");
		game.advance("QUESTION_CLOSED", 1);
		game.advance("LEADERBOARD", 1);
		// Nobody has the second one right, and one does not answer.
		answer(bo, game, boToken, 2, "b");
		game.advance("QUESTION_OPEN", 2);
		game.finish();
		awaitSaved(1);

		JsonNode questions = hostedQuestions(owner);
		assertThat(questions).hasSize(2);
		JsonNode first = questions.get(0);
		assertThat(first.path("number").asInt()).isOne();
		assertThat(first.at("/design/rows/0/0/blocks/0/text").asString()).isEqualTo("?");
		assertThat(first.at("/solution/k1/0").asString()).isEqualTo("a");
		assertThat(first.path("players").asInt()).isEqualTo(2);
		assertThat(first.path("right").asInt()).isOne();
		assertThat(first.has("share")).isFalse();
		assertThat(first.at("/counts/k1/a").asInt()).isOne();
		assertThat(first.at("/counts/k1/b").asInt()).isOne();
		JsonNode second = questions.get(1);
		assertThat(second.path("right").asInt()).isZero();
		assertThat(second.at("/counts/k1/b").asInt()).isOne();
		assertThat(second.at("/counts/k1/a").asInt()).isZero();
	}

	/**
	 * A deleted player's answers are gone, and a game from before, whose answers say no more than
	 * answer, share and points, is read the same way. What is not known is left out.
	 */
	@Test
	void whatIsNotStoredIsLeftOut() {
		var owner = loggedIn("host");
		var game = game(owner);
		var bo = loggedIn("bo");
		var guest = browser();
		playOne(game, bo, join(bo, game, "Bo"), guest, join(guest, game, "Guest"));
		awaitSaved(1);
		jdbc.sql("""
				UPDATE game_result SET answers =
					'[{"number": 1, "answer": {"k1": ["b"]}, "share": 0.0, "points": 0}]'
				WHERE nickname = 'Guest'""").update();
		assertThat(bo.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);

		JsonNode first = hostedQuestions(owner).get(0);
		assertThat(first.path("players").asInt()).isOne();
		assertThat(first.path("right").asInt()).isZero();
		assertThat(first.at("/counts/k1/a").asInt()).isZero();

		jdbc.sql("UPDATE game_result SET answers = NULL").update();
		JsonNode none = hostedQuestions(owner).get(0);
		assertThat(none.has("players")).isFalse();
		assertThat(none.has("right")).isFalse();
		assertThat(none.has("counts")).isFalse();
		assertThat(none.at("/solution/k1/0").asString()).isEqualTo("a");
	}
}
