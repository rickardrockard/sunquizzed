package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import javax.sql.DataSource;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.Logged;
import sunquizzed.PostgresTest;
import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.game.GameState.Phase;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.result.FinishedGame;
import sunquizzed.result.GameResults;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Saving games and loading them in another instance, as a restart does (ADR 0021). */
@Testcontainers
@ExtendWith(OutputCaptureExtension.class)
class SavedGameTest extends PostgresTest {

	private static final Duration READING = Duration.ofSeconds(3);

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	@Autowired JdbcClient jdbc;
	@Autowired JsonMapper json;
	@Autowired QuestionTypes types;
	@Autowired TransactionTemplate transaction;
	@Autowired Accounts accounts;
	@Autowired GameResults history;
	@Autowired DataSource dataSource;

	private final MutableClock clock = new MutableClock();

	/** One run of the application: what it has in memory is gone with it. */
	private final class Instance {

		final InMemoryGameStore store = new InMemoryGameStore();
		final GameService games;
		final GameSaver saver;

		Instance(GameResults results) {
			games = new GameService(store, new Recorder(), new PinThrottle(clock), clock, types, results);
			saver = new GameSaver(store, jdbc, transaction, json, clock, results, accounts, types);
		}

		/** Another instance with what was saved. */
		Instance restarted(GameResults results) {
			var next = new Instance(results);
			next.saver.load();
			return next;
		}

		Game game(String pin) {
			return store.findByPin(pin).orElseThrow();
		}
	}

	/** Results that are only kept here, and are pending while {@code pending}. */
	private static final class Kept implements GameResults {

		final List<FinishedGame> saved = new ArrayList<>();
		volatile boolean pending;

		@Override
		public void save(FinishedGame game) {
			saved.add(game);
		}

		@Override
		public boolean isPending(UUID gameId) {
			return pending;
		}
	}

	@BeforeEach
	void clear() {
		jdbc.sql("DELETE FROM saved_game").update();
		jdbc.sql("DELETE FROM game").update();
	}

	private UUID account() {
		UUID id = UUID.randomUUID();
		jdbc.sql("INSERT INTO account (id, subject, created_at) VALUES (?, ?, now())")
				.params(id, "subject " + id)
				.update();
		return id;
	}

	/** Questions with a time limit, where a right answer gives 1000 points however fast. */
	private static QuizCopy quiz() {
		var question = Games.question(Timing.LIMIT, (int) READING.toSeconds(), "[\"a\"]");
		return new QuizCopy(UUID.randomUUID(), 1, "Huvudstäder", QuizCopy.Playback.HOST, List.of(question, question));
	}

	/** The host's page and two players, one right and one wrong, in that order. */
	private record Table(String pin, String host, String anna, String bo) {
	}

	private Table table(Instance instance, UUID hostAccount) {
		Game game = instance.games.create(quiz(), hostAccount);
		String anna = instance.games.join(game.pin, UUID.randomUUID(), "Anna", "a");
		String bo = instance.games.join(game.pin, UUID.randomUUID(), "Bo", "a");
		return new Table(game.pin, game.host.token, anna, bo);
	}

	@Test
	void aLockSurvivesARestartAndAGameSavedWithoutOneIsOpen() {
		var first = new Instance(new Kept());
		Table table = table(first, account());
		first.games.lock(table.pin(), table.host(), true);
		first.saver.save();

		assertThat(first.restarted(new Kept()).game(table.pin()).locked).isTrue();

		jdbc.sql("UPDATE saved_game SET progress = progress - 'locked'").update();
		assertThat(first.restarted(new Kept()).game(table.pin()).locked).isFalse();
	}

	private Table pagedTable(Instance instance, int... after) {
		Game game = instance.games.create(Games.withPages(quiz(), after), account());
		String anna = instance.games.join(game.pin, UUID.randomUUID(), "Anna", "a");
		String bo = instance.games.join(game.pin, UUID.randomUUID(), "Bo", "a");
		return new Table(game.pin, game.host.token, anna, bo);
	}

	private static String where(Game game) {
		return game.phase + " " + game.questionNumber + " " + game.page;
	}

	@Test
	void aPageThatIsShownSurvivesARestart() {
		var results = new Kept();
		var instance = new Instance(results);
		Table table = pagedTable(instance, 0, 0, 1, 2, 2);
		var seen = new ArrayList<String>();

		while (instance.game(table.pin()).phase != Phase.FINISHED) {
			Game game = instance.game(table.pin());
			if (game.phase == Phase.PAGE) {
				String before = where(game);
				instance.saver.save();
				instance = instance.restarted(results);
				Game restored = instance.game(table.pin());
				assertThat(where(restored)).isEqualTo(before);
				var view = new GameViews(restored, types, clock.instant()).of(restored.host);
				assertThat(view.page().number()).isEqualTo(restored.page);
				assertThat(view.question()).isNull();
				seen.add(before);
				instance.games.advance(table.pin(), table.host(), Phase.PAGE, restored.questionNumber, null,
						restored.page);
			}
			else {
				step(instance, table);
			}
		}

		assertThat(seen).containsExactly("PAGE 0 1", "PAGE 0 2", "PAGE 1 1", "PAGE 2 1", "PAGE 2 2");
		assertThat(results.saved).singleElement().satisfies(game -> assertThat(game.players())
				.extracting(FinishedGame.Player::points)
				.containsExactly(2000, 0));
	}

	@ParameterizedTest
	@EnumSource(names = { "QUESTION_READING", "QUESTION_OPEN" })
	void aQuestionWithPagesBeforeItIsAskedAgainFromItsLastPage(Phase at) {
		var results = new Kept();
		var first = new Instance(results);
		Table table = pagedTable(first, 0, 1, 1);
		for (int number = 1; number <= 2; number++) {
			while (first.game(table.pin()).phase != at || first.game(table.pin()).questionNumber != number) {
				Game game = first.game(table.pin());
				if (game.phase == Phase.PAGE) {
					first.games.advance(table.pin(), table.host(), Phase.PAGE, game.questionNumber, null, game.page);
				}
				else {
					step(first, table);
				}
			}
			first.saver.save();

			first = first.restarted(results);

			Game restored = first.game(table.pin());
			assertThat(where(restored)).isEqualTo(number == 1 ? "PAGE 0 1" : "PAGE 1 2");
			first.games.advance(table.pin(), table.host(), Phase.PAGE, number - 1, null, restored.page);
			assertThat(restored.questionNumber).isEqualTo(number);
			assertThat(restored.phase).isEqualTo(Phase.QUESTION_READING);
		}
	}

	/** As 1.11.0 wrote them: the quiz without pages, and the progress without a page. */
	@ParameterizedTest
	@EnumSource(names = { "LOBBY", "QUESTION_CLOSED", "LEADERBOARD" })
	void aGameSavedWithoutPagesIsLoadedAndGoesOn(Phase at) {
		var first = new Instance(new Kept());
		Table table = table(first, account());
		while (first.game(table.pin()).phase != at) {
			step(first, table);
		}
		first.saver.save();
		assertThat(jdbc.sql("UPDATE saved_game SET quiz = quiz - 'pages', progress = progress - 'page'").update())
				.isOne();

		var second = first.restarted(new Kept());

		assertThat(second.game(table.pin()).quiz.pages()).isEmpty();
		while (second.game(table.pin()).phase != Phase.FINISHED) {
			step(second, table);
		}
	}

	@Test
	void aTrialIsNeverSaved() {
		var instance = new Instance(new Kept());
		var trial = instance.games.createTrial(quiz(), account(), "Anna");
		instance.games.advance(trial.game().pin, trial.game().host.token, Phase.LOBBY, 0);

		instance.saver.save();

		assertThat(jdbc.sql("SELECT count(*) FROM saved_game").query(Long.class).single()).isZero();
	}

	/** Takes the one step that the game is waiting for. */
	private void step(Instance instance, Table table) {
		Game game = instance.game(table.pin());
		int number = game.questionNumber;
		switch (game.phase) {
			case LOBBY, LEADERBOARD, QUESTION_CLOSED ->
				instance.games.advance(table.pin(), table.host(), game.phase, number);
			case QUESTION_READING -> {
				clock.advance(READING);
				instance.games.tick();
			}
			case QUESTION_OPEN -> {
				instance.games.answer(table.pin(), table.anna(), number, Games.json("{\"k1\":[\"a\"]}"));
				instance.games.answer(table.pin(), table.bo(), number, Games.json("{\"k1\":[\"b\"]}"));
			}
			case FINISHED -> throw new IllegalStateException("Already over");
		}
	}

	/** True or false, pick one and pick many, with what a player gives that is right. */
	@ParameterizedTest
	@CsvSource(delimiter = ';', value = { "one;{\"k1\":[\"b1\"]};{\"k1\":[\"b1\"]}",
			"one;{\"k1\":[\"b2\"]};{\"k1\":[\"b2\"]}", "many;{\"k1\":[\"b2\",\"b1\"]};{\"k1\":[\"b1\",\"b2\"]}" })
	void aDesignIsPlayedThroughARestartInTheMiddle(String pick, String sent, String kept) {
		String right = pick.equals("many") ? "[\"b1\",\"b2\"]" : "[\"b1\",\"b2\"]";
		var design = Games.json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"q","block":"text","text":"Which?"}]}],
				  [{"id":"a2","blocks":[{"id":"b1","block":"text","text":"Sant"},{"id":"b2","block":"text","text":"Falskt"},
				    {"id":"b3","block":"text","text":"Kanske"}]}]],
				 "asks":[{"id":"k1","do":"click","blocks":["b1","b2","b3"],"pick":"%s","right":%s}]}"""
				.formatted(pick, right));
		var question = new QuizCopy.Question(Timing.LIMIT, 20, (int) READING.toSeconds(), 1000, design);
		var results = new Kept();
		var first = new Instance(results);
		Game game = first.games.create(new QuizCopy(UUID.randomUUID(), 1, "Designed", QuizCopy.Playback.HOST,
				List.of(question)), account());
		String anna = first.games.join(game.pin, UUID.randomUUID(), "Anna", "a");
		String bo = first.games.join(game.pin, UUID.randomUUID(), "Bo", "a");
		first.games.advance(game.pin, game.host.token, game.phase, 0);

		String reading = shown(first.game(game.pin), first.game(game.pin).host);
		assertThat(reading).contains("Which?", "\"hidden\":true").doesNotContain("Sant", "right", "solution");
		clock.advance(READING);
		first.games.tick();
		first.games.answer(game.pin, anna, 1, Games.json(sent));
		String open = shown(first.game(game.pin), first.game(game.pin).host);
		assertThat(open).contains("Sant").doesNotContain("right", "solution", "counts");
		first.saver.save();

		var second = first.restarted(results);
		assertThat(second.game(game.pin).phase).isEqualTo(Phase.LOBBY);
		second.games.advance(game.pin, game.host.token, Phase.LOBBY, 0);
		clock.advance(READING);
		second.games.tick();
		second.games.answer(game.pin, anna, 1, Games.json(sent));
		// The same answer again is taken as a retry.
		second.games.answer(game.pin, anna, 1, Games.json(sent));
		second.games.answer(game.pin, bo, 1, Games.json("{\"k1\":[\"b3\"]}"));

		Game closed = second.game(game.pin);
		assertThat(closed.phase).isEqualTo(Phase.QUESTION_CLOSED);
		var host = Games.json(shown(closed, closed.host));
		assertThat(host.path("solution")).isEqualTo(Games.json("{\"k1\":" + right + "}"));
		assertThat(host.at("/answers/counts/k1/b3").asInt()).isOne();
		assertThat(host.at("/answers/counts/k1/b1").asInt() + host.at("/answers/counts/k1/b2").asInt())
				.isEqualTo(pick.equals("many") ? 2 : 1);
		assertThat(host.path("question").toString()).doesNotContain("right");
		assertThat(closed.players.values()).extracting(player -> player.points).containsExactly(1000, 0);
		second.games.finish(game.pin, game.host.token);
		assertThat(results.saved.getFirst().questions().getFirst().design()).isEqualTo(design);
		assertThat(results.saved.getFirst().players().getFirst().answers().getFirst().answer())
				.isEqualTo(Games.json(kept));
	}

	@Test
	void aMapWithMarksAndAPinIsSavedAndPlayedAfterARestart() {
		var design = Games.json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map",
				  "view":{"west":-25,"south":34,"east":45,"north":71},"layers":["borders","townNames"],
				  "marks":[{"area":"SE"},{"lat":59.33,"lon":18.07,"name":"Stockholm"}]}]}]],
				 "asks":[{"id":"k1","do":"pin","blocks":["m"],
				  "right":{"lat":42.7,"lon":23.32,"name":"Sofia","full":50,"none":1000}}]}""");
		var question = new QuizCopy.Question(Timing.LIMIT, 20, 0, 1000, design);
		var results = new Kept();
		var first = new Instance(results);
		Game game = first.games.create(new QuizCopy(UUID.randomUUID(), 1, "Mapped", QuizCopy.Playback.HOST,
				List.of(question)), account());
		String anna = first.games.join(game.pin, UUID.randomUUID(), "Anna", "a");
		first.saver.save();

		var second = first.restarted(results);
		second.games.advance(game.pin, game.host.token, Phase.LOBBY, 0);
		String open = shown(second.game(game.pin), second.game(game.pin).host);
		assertThat(open).contains("\"marks\"", "borders").doesNotContain("Sofia", "Stockholm", "townNames");
		// About 500 km north of Sofia: between all and nothing.
		second.games.answer(game.pin, anna, 1, Games.json("{\"k1\":{\"lat\":47.1966,\"lon\":23.32}}"));
		second.saver.save();

		var third = second.restarted(results);
		var host = Games.json(shown(third.game(game.pin), third.game(game.pin).host));
		assertThat(host.at("/solution/k1/name").asString()).isEqualTo("Sofia");
		assertThat(host.at("/answers/given/k1/0/nickname").asString()).isEqualTo("Anna");
		assertThat(host.at("/question/design").toString()).contains("Stockholm", "townNames");
		assertThat(third.game(game.pin).players.values()).extracting(player -> player.points).containsExactly(526);
		third.games.finish(game.pin, game.host.token);
		assertThat(results.saved.getFirst().questions().getFirst().design()).isEqualTo(design);
	}

	@Test
	void partsMinusAndTheResultAreSavedAndReachTheHistory() {
		var design = Games.json(PartsGameTest.DESIGN);
		var question = new QuizCopy.Question(Timing.LIMIT, 600, 0, 100, design);
		var results = new Kept();
		var first = new Instance(results);
		Game game = first.games.create(new QuizCopy(UUID.randomUUID(), 1, "Parts", QuizCopy.Playback.HOST,
				List.of(question)), account());
		String anna = first.games.join(game.pin, UUID.randomUUID(), "Anna", "a");
		first.games.advance(game.pin, game.host.token, game.phase, 0);
		first.games.answer(game.pin, anna, 1, Games.json("{\"k1\":\"Olso\",\"k3\":7}"));
		assertThat(first.game(game.pin).phase).isEqualTo(Phase.QUESTION_CLOSED);
		first.saver.save();

		var second = first.restarted(results);
		second.games.rule(game.pin, game.host.token, 1, List.of(new GameService.Ruling("k1", "olso", true)));
		// A retry of the answer that was saved.
		second.games.answer(game.pin, anna, 1, Games.json("{\"k3\":7.0,\"k1\":\"olso\"}"));
		second.saver.save();
		var third = second.restarted(results);
		var player = third.game(game.pin).players.values().iterator().next();
		assertThat(player.result.points()).isEqualTo(195);
		assertThat(player.result.tally().missed()).isOne();
		third.games.finish(game.pin, game.host.token);

		assertThat(results.saved.getFirst().questions().getFirst().design()).isEqualTo(design);
		assertThat(results.saved.getFirst().players().getFirst().answers().getFirst().tally()).isEqualTo(player.result.tally());
		assertThat(results.saved.getFirst().players().getFirst().answers().getFirst().shares())
				.isEqualTo(Games.json("{\"k1\":1.0,\"k3\":1.0}"));
	}

	@Test
	void pointsOfTheirOwnSurviveARestartAndReachTheHistory() {
		var own = (ObjectNode) Games.json(PartsGameTest.DESIGN);
		((ObjectNode) own.path("asks").path(2)).put("points", 40);
		var counted = (ObjectNode) Games.json(PartsGameTest.DESIGN);
		counted.remove("minus");
		counted.putArray("pointsByCount").add(1).add(2).add(5);
		var questions = List.of(new QuizCopy.Question(Timing.LIMIT, 600, 0, 100, own),
				new QuizCopy.Question(Timing.LIMIT, 600, 0, 5, counted));
		var results = new Kept();
		var first = new Instance(results);
		Game game = first.games.create(new QuizCopy(UUID.randomUUID(), 1, "Parts", QuizCopy.Playback.HOST, questions),
				account());
		String anna = first.games.join(game.pin, UUID.randomUUID(), "Anna", "a");
		first.games.advance(game.pin, game.host.token, game.phase, 0);
		first.games.answer(game.pin, anna, 1, Games.json("{\"k1\":\"Olso\",\"k3\":7}"));
		first.saver.save();

		var second = first.restarted(results);
		// Judged anew from the saved design: 40 for the number, and 100 for the text, less 5 for the missed one.
		second.games.rule(game.pin, game.host.token, 1, List.of(new GameService.Ruling("k1", "olso", true)));
		assertThat(second.game(game.pin).players.values().iterator().next().points).isEqualTo(135);
		second.games.advance(game.pin, game.host.token, Phase.QUESTION_CLOSED, 1);
		second.games.advance(game.pin, game.host.token, Phase.LEADERBOARD, 1);
		second.saver.save();
		var third = second.restarted(results);
		// The open question was not saved: it is asked again.
		third.games.advance(game.pin, game.host.token, Phase.LEADERBOARD, 1);
		third.games.answer(game.pin, anna, 2, Games.json("{\"k2\":\"Bergen\",\"k3\":7}"));
		assertThat(third.game(game.pin).players.values().iterator().next().points).isEqualTo(137);
		third.games.finish(game.pin, game.host.token);

		assertThat(results.saved.getFirst().questions()).extracting(FinishedGame.Question::design)
				.containsExactly(own, counted);
		assertThat(results.saved.getFirst().players().getFirst().points()).isEqualTo(137);
	}

	@Test
	void theStepOfAnAnswerIsSavedAndARestartAsksAgainFromTheFirst() {
		var design = Games.json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"c","block":"text","text":"Clue.","step":2},
				  {"id":"f","block":"field"}]}]],
				 "stepPoints":[60],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]}""");
		var question = new QuizCopy.Question(Timing.LIMIT, 10, 0, 100, design);
		var results = new Kept();
		var first = new Instance(results);
		Game game = first.games.create(new QuizCopy(UUID.randomUUID(), 1, "Clues", QuizCopy.Playback.HOST,
				List.of(question)), account());
		String anna = first.games.join(game.pin, UUID.randomUUID(), "Anna", "a");
		first.games.advance(game.pin, game.host.token, game.phase, 0);
		first.games.advance(game.pin, game.host.token, game.phase, 1, 1);
		first.saver.save();

		var second = first.restarted(results);
		second.games.advance(game.pin, game.host.token, Phase.LOBBY, 0);
		assertThat(second.game(game.pin).step).isOne();
		assertThat(shown(second.game(game.pin), second.game(game.pin).host)).doesNotContain("Clue.");
		second.games.advance(game.pin, game.host.token, Phase.QUESTION_OPEN, 1, 1);
		second.games.answer(game.pin, anna, 1, Games.json("{\"k1\":\"Olso\"}"));
		second.saver.save();

		var third = second.restarted(results);
		assertThat(shown(third.game(game.pin), third.game(game.pin).host)).contains("Clue.", "\"step\":2");
		third.games.rule(game.pin, game.host.token, 1, List.of(new GameService.Ruling("k1", "olso", true)));
		assertThat(third.game(game.pin).players.values().iterator().next().points).isEqualTo(60);
		third.games.finish(game.pin, game.host.token);
		assertThat(results.saved.getFirst().players().getFirst().points()).isEqualTo(60);
		assertThat(results.saved.getFirst().players().getFirst().answers().getFirst().maxPoints()).isEqualTo(60);
	}

	private String shown(Game game, Participant participant) {
		game.lock.lock();
		try {
			return json.writeValueAsString(new GameViews(game, types, clock.instant()).of(participant));
		}
		finally {
			game.lock.unlock();
		}
	}

	/** Each step of a game of two questions, and what a restart there leads back to. */
	enum Step {
		LOBBY(Phase.LOBBY, 0, Phase.LOBBY, 0),
		READING_1(Phase.QUESTION_READING, 1, Phase.LOBBY, 0),
		OPEN_1(Phase.QUESTION_OPEN, 1, Phase.LOBBY, 0),
		CLOSED_1(Phase.QUESTION_CLOSED, 1, Phase.QUESTION_CLOSED, 1),
		LEADERBOARD_1(Phase.LEADERBOARD, 1, Phase.LEADERBOARD, 1),
		READING_2(Phase.QUESTION_READING, 2, Phase.LEADERBOARD, 1),
		OPEN_2(Phase.QUESTION_OPEN, 2, Phase.LEADERBOARD, 1),
		CLOSED_2(Phase.QUESTION_CLOSED, 2, Phase.QUESTION_CLOSED, 2),
		FINISHED(Phase.FINISHED, 2, Phase.FINISHED, 2);

		final Phase at;
		final int question;
		final Phase back;
		final int backTo;

		Step(Phase at, int question, Phase back, int backTo) {
			this.at = at;
			this.question = question;
			this.back = back;
			this.backTo = backTo;
		}
	}

	@ParameterizedTest
	@EnumSource
	void aRestartAtAnyStepKeepsThePointsAndTheGameIsInTheHistoryOnce(Step step) throws Exception {
		var first = new Instance(history);
		Table table = table(first, account());
		while (first.game(table.pin()).phase != step.at || first.game(table.pin()).questionNumber != step.question) {
			step(first, table);
		}
		if (step.at == Phase.QUESTION_OPEN) {
			first.games.answer(table.pin(), table.anna(), step.question, Games.json("{\"k1\":[\"a\"]}"));
		}
		long revision = first.game(table.pin()).revision;
		first.saver.save();
		clock.advance(Duration.ofSeconds(5));

		var second = first.restarted(history);
		Game game = second.game(table.pin());
		assertThat(game.phase).isEqualTo(step.back);
		assertThat(game.questionNumber).isEqualTo(step.backTo);
		assertThat(game.revision).isGreaterThan(revision);
		while (game.phase != Phase.FINISHED) {
			step(second, table);
		}
		assertThat(game.players.values()).extracting(player -> player.points).containsExactly(2000, 0);
		second.games.tick();
		second.saver.save();
		// Also a restart after the end.
		var third = second.restarted(history);
		third.games.tick();

		awaitHistory();
		assertThat(jdbc.sql("SELECT points FROM game_result ORDER BY number").query(Integer.class).list())
				.containsExactly(2000, 0);
		assertThat(jdbc.sql("SELECT count(*) FROM game").query(Integer.class).single()).isOne();
	}

	/** Until the results are in, and any second copy would have been too. */
	private void awaitHistory() throws InterruptedException {
		long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
		while (jdbc.sql("SELECT count(*) FROM game").query(Integer.class).single() == 0
				|| history.isPending(savedId())) {
			assertThat(System.nanoTime()).isLessThan(deadline);
			Thread.sleep(50);
		}
	}

	private UUID savedId() {
		return jdbc.sql("SELECT id FROM saved_game").query(UUID.class).single();
	}

	@Test
	void everyoneSeesTheSameAfterARestart() {
		var first = new Instance(new Kept());
		Table table = table(first, null);
		while (first.game(table.pin()).phase != Phase.QUESTION_CLOSED) {
			step(first, table);
		}
		first.saver.save();
		var second = first.restarted(new Kept());

		Game before = first.game(table.pin());
		Game after = second.game(table.pin());
		after.revision = before.revision;
		for (String token : List.of(table.anna(), table.bo())) {
			assertThat(view(after, second.store.findByToken(token).orElseThrow()))
					.isEqualTo(view(before, first.store.findByToken(token).orElseThrow()));
		}
		// The host's list shows who is connected, which nobody is in either.
		assertThat(view(after, after.host)).isEqualTo(view(before, before.host));
	}

	private tools.jackson.databind.JsonNode view(Game game, Participant participant) {
		return json.valueToTree(new GameViews(game, types, clock.instant()).of(participant));
	}

	@Test
	void tokensAndJoinIdsAreSavedAsHashesAndGoOnWorking() {
		var first = new Instance(new Kept());
		UUID hostAccount = account();
		Game game = first.games.create(quiz(), hostAccount);
		String host = game.host.token;
		UUID joinId = UUID.randomUUID();
		String player = first.games.join(game.pin, joinId, "Anna", "a");
		Player removed = first.games.join(game.pin, UUID.randomUUID(), "Out", "a", null);
		first.games.removePlayer(game.pin, host, removed.id);
		first.saver.save();

		String row = jdbc.sql("SELECT quiz::text || progress::text FROM saved_game").query(String.class).single();
		assertThat(row).doesNotContain(host, player, removed.token, joinId.toString()).contains("Anna");

		var second = first.restarted(new Kept());
		// The same join again: the same player, by another token, and the first one still works.
		String again = second.games.join(game.pin, joinId, "Anna", "a");
		assertThat(again).isNotEqualTo(player);
		assertThat(second.store.findByToken(again)).isEqualTo(second.store.findByToken(player));
		assertThat(second.game(game.pin).players).hasSize(1);
		assertThatThrownBy(() -> second.games.answer(game.pin, removed.token, 1, Games.json("{}")))
				.isInstanceOfSatisfying(ApiException.class,
						refusal -> assertThat(refusal.code()).isEqualTo(ErrorCode.PLAYER_REMOVED));
		// The host from another browser, after logging in.
		String listed = second.games.gamesOf(hostAccount).getFirst().token();
		second.games.advance(game.pin, listed, Phase.LOBBY, 0);
		second.games.finish(game.pin, host);
		// The new tokens are saved too.
		second.saver.save();
		var third = second.restarted(new Kept());
		assertThat(third.store.findByToken(again)).isPresent();
		assertThat(third.store.findByToken(listed)).isPresent();
		assertThat(third.store.findByToken(player)).isPresent();
	}

	/** An open question is asked again, and the rulings on the one before still count. */
	@Test
	void theHostsRulingsSurvive() {
		var question = Games.typed(Timing.LIMIT);
		var first = new Instance(new Kept());
		Game game = first.games.create(new QuizCopy(UUID.randomUUID(), 1, "t", QuizCopy.Playback.HOST,
				List.of(question, question)));
		String host = game.host.token;
		String anna = first.games.join(game.pin, UUID.randomUUID(), "Anna", "a");
		String bo = first.games.join(game.pin, UUID.randomUUID(), "Bo", "a");
		first.games.advance(game.pin, host, Phase.LOBBY, 0);
		first.games.answer(game.pin, anna, 1, Games.json("{\"k1\":\"Christiania\"}"));
		first.games.answer(game.pin, bo, 1, Games.json("{\"k1\":\"Bergen\"}"));
		first.games.rule(game.pin, host, 1, List.of(new GameService.Ruling("k1", "christiania", true),
				new GameService.Ruling("k1", "bergen", false)));
		first.games.advance(game.pin, host, Phase.QUESTION_CLOSED, 1);
		first.games.advance(game.pin, host, Phase.LEADERBOARD, 1);
		first.games.answer(game.pin, anna, 2, Games.json("{\"k1\":\"Oslo\"}"));
		first.saver.save();

		var second = first.restarted(new Kept());
		Game back = second.game(game.pin);
		assertThat(back.distinctAnswers).containsOnlyKeys("k1:christiania", "k1:bergen");
		// A changed ruling leaves the others.
		second.games.rule(game.pin, host, 1, List.of(new GameService.Ruling("k1", "bergen", true)));
		assertThat(back.players.values()).extracting(player -> player.points).containsExactly(1000, 1000);
		second.games.advance(game.pin, host, Phase.LEADERBOARD, 1);
		second.games.answer(game.pin, anna, 2, Games.json("{\"k1\":\"Bergen\"}"));
		second.games.answer(game.pin, bo, 2, Games.json("{\"k1\":\"Oslo\"}"));
		assertThat(back.players.values()).extracting(player -> player.points).containsExactly(1000, 2000);
	}

	/** A player whose account was deleted keeps the points, also if the host rules again. */
	@Test
	void whatAPlayerWasGivenStaysWhenTheAccountIsGone() {
		var question = Games.typed(Timing.LIMIT);
		var first = new Instance(new Kept());
		Game game = first.games.create(
				new QuizCopy(UUID.randomUUID(), 1, "t", QuizCopy.Playback.HOST, List.of(question, question)));
		String host = game.host.token;
		UUID gone = account();
		Player anna = first.games.join(game.pin, UUID.randomUUID(), "Anna", "a", gone);
		Player waiting = first.games.join(game.pin, UUID.randomUUID(), "Waits", "a", gone = account());
		String bo = first.games.join(game.pin, UUID.randomUUID(), "Bo", "a");
		first.games.advance(game.pin, host, Phase.LOBBY, 0);
		first.games.answer(game.pin, anna.token, 1, Games.json("{\"k1\":\"Oslo\"}"));
		first.games.answer(game.pin, waiting.token, 1, Games.json("{\"k1\":\"Olso\"}"));
		first.games.answer(game.pin, bo, 1, Games.json("{\"k1\":\"Bergen\"}"));
		jdbc.sql("DELETE FROM account WHERE id IN (?, ?)").params(anna.accountId, gone).update();
		first.saver.save();

		String row = jdbc.sql("SELECT progress::text FROM saved_game").query(String.class).single();
		assertThat(row).doesNotContain(anna.accountId.toString(), gone.toString(), "Anna", "Waits", "Oslo", "Olso",
				"olso");
		var second = first.restarted(new Kept());
		second.games.rule(game.pin, host, 1, List.of(new GameService.Ruling("k1", "bergen", true)));
		Game back = second.game(game.pin);
		assertThat(back.players.values()).extracting(player -> player.points).containsExactly(1000, 0, 1000);
		assertThat(back.players.values()).extracting(player -> player.nickname)
				.containsExactly(SavedGame.FORGOTTEN, SavedGame.FORGOTTEN, "Bo");
		// Nothing waits for the host that the host cannot rule on.
		second.games.advance(game.pin, host, Phase.QUESTION_CLOSED, 1);
	}

	/** Killed after the end and before the history had it: handed over again, with the same date. */
	@Test
	void aFinishedGameIsHandedOverAgain() {
		var results = new Kept();
		var first = new Instance(results);
		Table table = table(first, account());
		while (first.game(table.pin()).phase != Phase.FINISHED) {
			step(first, table);
		}
		first.saver.save();
		clock.advance(Duration.ofMinutes(5));

		var again = new Kept();
		var second = first.restarted(again);
		second.games.tick();
		second.games.tick();

		assertThat(again.saved).hasSize(1);
		// As JSON: jsonb sorts the keys of an object.
		assertThat(json.valueToTree(again.saved.getFirst()).equals(json.valueToTree(results.saved.getFirst())))
				.isTrue();
	}

	/** A restored backup brings back the games that ran then. */
	@Test
	void aGameThatIsWeeksOldEndsAtOnceAndIsInTheHistoryOnce() throws Exception {
		var first = new Instance(history);
		Table table = table(first, account());
		while (first.game(table.pin()).phase != Phase.QUESTION_CLOSED) {
			step(first, table);
		}
		first.saver.save();
		var closed = clock.instant();
		clock.advance(Duration.ofDays(21));

		var second = first.restarted(history);
		second.games.tick();

		assertThat(second.store.all()).isEmpty();
		awaitHistory();
		assertThat(jdbc.sql("SELECT finished_at FROM game").query(java.time.OffsetDateTime.class).single().toInstant())
				.isEqualTo(closed);
		second.saver.save();
		assertThat(rows()).isZero();
	}

	@Test
	void aRemovedGameKeepsItsRowUntilTheHistoryHasIt() {
		var results = new Kept();
		var instance = new Instance(results);
		Table table = table(instance, account());
		step(instance, table);
		instance.saver.save();
		results.pending = true;
		clock.advance(GameService.HOST_ABSENCE);
		instance.games.tick();
		instance.saver.save();
		assertThat(rows()).isOne();

		results.pending = false;
		instance.saver.save();
		assertThat(rows()).isZero();
	}

	private int rows() {
		return jdbc.sql("SELECT count(*) FROM saved_game").query(Integer.class).single();
	}

	@Test
	void aRowThatCannotBeReadIsSkippedAndGoesWhenOld(CapturedOutput output) {
		var first = new Instance(new Kept());
		Table good = table(first, null);
		first.saver.save();
		var secrets = List.of("Smeknamnet-Xyzzy", "Svaret-Plugh", "Token-Quux");
		// Not a game, not the right types, and a format that is not known.
		for (var row : List.of(new String[] { "1", "{\"pin\":\"Smeknamnet-Xyzzy\"}" },
				new String[] { "1", "{\"questionNumber\":\"Svaret-Plugh\",\"phase\":\"Token-Quux\"}" },
				new String[] { "2", "{}" })) {
			jdbc.sql("""
					INSERT INTO saved_game (id, created_at, format, quiz, progress)
					SELECT gen_random_uuid(), ?, ?::int, quiz, ?::jsonb FROM saved_game LIMIT 1""")
					.params(clock.instant().atOffset(java.time.ZoneOffset.UTC), row[0], row[1])
					.update();
		}

		var second = first.restarted(new Kept());
		assertThat(second.store.all()).extracting(game -> game.pin).containsExactly(good.pin());
		assertThat(rows()).isEqualTo(4);
		assertThat(output.getAll()).contains("cannot be read and is skipped")
				.doesNotContain(secrets.toArray(String[]::new))
				.doesNotContain(good.anna(), "Anna");

		clock.advance(GameService.MAX_AGE);
		var third = second.restarted(new Kept());
		// The readable one is as old, and is loaded: it ends at the first tick.
		assertThat(third.store.all()).hasSize(1);
		assertThat(rows()).isOne();
		assertThat(output.getAll()).contains("cannot be read and is deleted");
	}

	@Test
	void aRowThatIsTooLargeIsSkippedWithoutBeingReadAndTheRestAreLoaded(CapturedOutput output) {
		var first = new Instance(new Kept());
		Table good = table(first, null);
		first.saver.save();
		// Newer than the good one, so they come first: too large, and nested too deeply to be read.
		jdbc.sql("""
				INSERT INTO saved_game (id, created_at, format, quiz, progress)
				SELECT gen_random_uuid(), ?, 1, to_jsonb(repeat('x', ?)), progress FROM saved_game""")
				.params(clock.instant().plusSeconds(1).atOffset(java.time.ZoneOffset.UTC),
						(int) GameSaver.MAX_SAVED_QUIZ_BYTES)
				.update();
		jdbc.sql("""
				INSERT INTO saved_game (id, created_at, format, quiz, progress)
				SELECT gen_random_uuid(), ?, 1, (repeat('[', 5000) || repeat(']', 5000))::jsonb, progress
				FROM saved_game WHERE octet_length(quiz::text) < 100000""")
				.params(clock.instant().plusSeconds(2).atOffset(java.time.ZoneOffset.UTC))
				.update();

		var second = first.restarted(new Kept());

		assertThat(second.store.all()).extracting(game -> game.pin).containsExactly(good.pin());
		assertThat(rows()).isEqualTo(3);
		assertThat(output.getAll()).contains("is too large and is skipped", "cannot be read and is skipped");
	}

	@Test
	void onlyWhatFitsWithinTheBoundOfAllGamesIsLoadedTheNewestFirst(CapturedOutput output) {
		var first = new Instance(new Kept());
		Table old = table(first, null);
		clock.advance(Duration.ofMinutes(1));
		Table newer = table(first, null);
		first.saver.save();
		long one = first.game(old.pin()).size;

		var store = new InMemoryGameStore();
		new GameSaver(store, jdbc, transaction, json, clock, new Kept(), accounts, types,
				new GameSizes.Bounds(one, one)).load();

		assertThat(store.all()).extracting(game -> game.pin).containsExactly(newer.pin());
		assertThat(output.getAll()).contains("does not fit beside the newer ones and is skipped");
	}

	@Test
	void savingGoesOnAfterTheDatabaseHasFailed(CapturedOutput output) {
		var instance = new Instance(new Kept());
		Table table = table(instance, null);
		jdbc.sql("ALTER TABLE saved_game RENAME TO saved_game_away").update();
		try {
			instance.saver.save();
			instance.saver.save();
			// The game goes on.
			step(instance, table);
		}
		finally {
			jdbc.sql("ALTER TABLE saved_game_away RENAME TO saved_game").update();
		}
		instance.saver.save();

		assertThat(instance.restarted(new Kept()).game(table.pin()).players).hasSize(2);
		assertThat(Logged.here(output)).containsOnlyOnce("Could not save running games")
				.contains("Running games are saved again")
				.doesNotContain(table.anna());
	}

	@Test
	void aGameIsNotHeldWhileTheDatabaseIsWaitedFor() throws Exception {
		var instance = new Instance(new Kept());
		Table table = table(instance, null);
		step(instance, table);
		step(instance, table);
		try (var holder = dataSource.getConnection()) {
			holder.setAutoCommit(false);
			holder.createStatement().execute("LOCK TABLE saved_game");
			var saving = CompletableFuture.runAsync(instance.saver::save);
			long deadline = System.nanoTime() + Duration.ofSeconds(5).toNanos();
			while (jdbc.sql("SELECT count(*) FROM pg_locks WHERE NOT granted").query(Integer.class).single() == 0) {
				assertThat(System.nanoTime()).isLessThan(deadline);
				Thread.sleep(20);
			}
			// Both answers and the closing of the question, while the save waits.
			CompletableFuture.runAsync(() -> step(instance, table)).get(2, TimeUnit.SECONDS);
			assertThat(saving).isNotDone();
			holder.rollback();
			saving.get(10, TimeUnit.SECONDS);
		}
		assertThat(instance.game(table.pin()).phase).isEqualTo(Phase.QUESTION_CLOSED);
		instance.saver.save();
		assertThat(instance.restarted(new Kept()).game(table.pin()).phase).isEqualTo(Phase.QUESTION_CLOSED);
	}

	/** Many join and answer while the game is saved over and over: the last save has all of it. */
	@Test
	void savingWhileManyJoinAndAnswerLosesNothing() throws Exception {
		var instance = new Instance(new Kept());
		Game game = instance.games.create(quiz());
		var done = new java.util.concurrent.atomic.AtomicBoolean();
		var saving = CompletableFuture.runAsync(() -> {
			while (!done.get()) {
				instance.saver.save();
			}
		});
		List<String> tokens;
		try (var threads = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
			tokens = threads.invokeAll(java.util.stream.IntStream.range(0, 200)
					.<java.util.concurrent.Callable<String>>mapToObj(
							i -> () -> instance.games.join(game.pin, UUID.randomUUID(), "p" + i, "a"))
					.toList()).stream().map(java.util.concurrent.Future::resultNow).toList();
			instance.games.advance(game.pin, game.host.token, Phase.LOBBY, 0);
			clock.advance(READING);
			instance.games.tick();
			threads.invokeAll(tokens.stream().<java.util.concurrent.Callable<Void>>map(token -> () -> {
				instance.games.answer(game.pin, token, 1, Games.json("{\"k1\":[\"a\"]}"));
				return null;
			}).toList()).forEach(java.util.concurrent.Future::resultNow);
		}
		done.set(true);
		saving.get(10, TimeUnit.SECONDS);
		instance.saver.save();

		var second = instance.restarted(new Kept());
		assertThat(second.game(game.pin).players.values()).hasSize(200).allMatch(player -> player.points == 1000);
		assertThat(tokens).allSatisfy(token -> assertThat(second.store.findByToken(token)).isPresent());
	}
}
