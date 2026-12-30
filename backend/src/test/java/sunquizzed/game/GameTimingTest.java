package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static sunquizzed.game.GameState.Phase.LEADERBOARD;
import static sunquizzed.game.GameState.Phase.QUESTION_CLOSED;
import static sunquizzed.game.GameState.Phase.QUESTION_OPEN;
import static sunquizzed.game.GameState.Phase.QUESTION_READING;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.result.FinishedGame;

/** The three timings of a question (ADR 0014), with a clock that the test turns. */
class GameTimingTest {

	/** Long past any time limit, but not so long that the game is removed. */
	private static final Duration AGES = Duration.ofMinutes(20);

	private final MutableClock clock = new MutableClock();
	private final InMemoryGameStore store = new InMemoryGameStore();
	private final Recorder publisher = new Recorder();
	private final List<FinishedGame> saved = new ArrayList<>();
	private final GameService games = new GameService(store, publisher, new PinThrottle(clock), clock,
			TestQuestionTypes.create(), saved::add);

	private Game game(UUID host, Timing... timings) {
		Game game = games.create(Games.quiz(timings), host);
		games.connect("host", game.host.token);
		return game;
	}

	private Game game(Timing... timings) {
		return game(null, timings);
	}

	/** A player with one connection, which is the token. */
	private Player join(Game game, String nickname) {
		String token = games.join(game.pin, UUID.randomUUID(), nickname, "10.0.0.1");
		games.connect(token, token);
		return (Player) store.findByToken(token).orElseThrow();
	}

	private void advance(Game game) {
		games.advance(game.pin, game.host.token, game.phase, game.questionNumber);
	}

	private void answer(Game game, Player player, String option) {
		games.answer(game.pin, player.token, game.questionNumber, Games.json("{\"selected\":[\"" + option + "\"]}"));
	}

	private void tickAfter(Duration time) {
		clock.advance(time);
		games.tick();
	}

	/** The phone goes to sleep, and is long gone for the game. */
	private void sleep(Player player) {
		games.disconnected(player.token);
		tickAfter(GameService.PLAYER_GRACE);
		assertThat(player.connected).isFalse();
	}

	private GameState view(Game game, Participant participant) {
		return new GameViews(game, TestQuestionTypes.create(), clock.instant()).of(participant);
	}

	@Test
	void theStateTellsTheTimingAndTheTimeLimitOnlyIfThereIsOne() {
		Game game = game(Timing.SPEED, Timing.LIMIT, Timing.NONE);
		Player bo = join(game, "Bo");

		for (Timing timing : Timing.values()) {
			advance(game);
			boolean limited = timing != Timing.NONE;
			for (Participant who : List.of(bo, game.host)) {
				var open = view(game, who).question();
				assertThat(open.timing()).isEqualTo(timing);
				assertThat(open.timeLimitMillis()).isEqualTo(limited ? 20_000L : null);
				assertThat(open.timeLeftMillis()).isEqualTo(limited ? 20_000L : null);
				String sent = Games.JSON.writeValueAsString(view(game, who));
				assertThat(sent).contains("\"timing\":\"" + timing.code() + "\"");
				assertThat(sent.contains("timeLimitMillis")).isEqualTo(limited);
				assertThat(sent.contains("timeLeftMillis")).isEqualTo(limited);
			}
			advance(game);
			assertThat(view(game, bo).question().timing()).isEqualTo(timing);
			assertThat(view(game, bo).question().timeLimitMillis()).isEqualTo(limited ? 20_000L : null);
			assertThat(view(game, bo).question().timeLeftMillis()).isNull();
			if (game.questionNumber < 3) {
				advance(game);
			}
		}
	}

	@Test
	void withoutALimitTheOptionsAreShownAtOnceWhateverTheReadingTime() {
		String scoring = "{\"correct\":[\"a\"]}";
		var quiz = new QuizCopy(UUID.randomUUID(), 1, "q", QuizCopy.Playback.HOST,
				List.of(Games.question(Timing.NONE, 10, scoring), Games.question(Timing.LIMIT, 10, scoring),
						Games.question(Timing.NONE, 60, scoring)));
		Game game = games.create(quiz);
		games.connect("host", game.host.token);
		Player bo = join(game, "Bo");
		join(game, "Cy");

		advance(game);

		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		for (Participant who : List.of(bo, game.host)) {
			var open = view(game, who).question();
			assertThat(open.input().path("options")).hasSize(3);
			assertThat(open.readingTimeMillis()).isNull();
			assertThat(open.readingTimeLeftMillis()).isNull();
		}
		answer(game, bo, "a");
		advance(game);
		advance(game);

		// With a time limit it is read first, also when speed gives nothing.
		advance(game);
		assertThat(game.phase).isEqualTo(QUESTION_READING);
		tickAfter(Duration.ofSeconds(10));
		advance(game);
		advance(game);

		advance(game);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		answer(game, bo, "a");
		assertThat(bo.answers).containsKey(3);
	}

	@Test
	void onlyWithSpeedDoesAFasterAnswerGiveMore() {
		Game game = game(Timing.SPEED, Timing.LIMIT, Timing.NONE);
		Player bo = join(game, "Bo");
		join(game, "Cy");
		var points = new ArrayList<Integer>();

		for (int number = 1; number <= 3; number++) {
			advance(game);
			clock.advance(Duration.ofSeconds(10));
			answer(game, bo, "a");
			advance(game);
			points.add(bo.result.points());
			if (number < 3) {
				advance(game);
			}
		}

		assertThat(points).containsExactly(750, 1000, 1000);
	}

	@Test
	void aLimitWithoutTheBonusClosesAsOne() {
		Game game = game(Timing.LIMIT);
		Player bo = join(game, "Bo");
		Player cy = join(game, "Cy");
		advance(game);
		answer(game, bo, "a");

		tickAfter(Duration.ofMillis(20_999));
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		tickAfter(Duration.ofMillis(1));
		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(bo.points).isEqualTo(1000);
		assertThat(cy.points).isZero();
	}

	@Test
	void aLimitDoesNotWaitForASleepingPlayer() {
		Game game = game(Timing.LIMIT);
		Player bo = join(game, "Bo");
		Player sleeper = join(game, "Cy");
		advance(game);
		sleep(sleeper);

		answer(game, bo, "a");

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
	}

	@Test
	void withoutALimitASleepingPlayerIsWaitedForAndMayAnswerLate() {
		Game game = game(Timing.NONE);
		Player bo = join(game, "Bo");
		Player sleeper = join(game, "Cy");
		advance(game);
		answer(game, bo, "a");
		sleep(sleeper);
		tickAfter(AGES);

		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		assertThat(view(game, game.host).answers()).extracting(GameState.Answers::received,
				GameState.Answers::expected).containsExactly(1, 2);

		games.connect("again", sleeper.token);
		answer(game, sleeper, "a");

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(sleeper.points).isEqualTo(1000);
	}

	@Test
	void withoutALimitTheHostMayGoOn() {
		Game game = game(Timing.NONE);
		Player bo = join(game, "Bo");
		Player cy = join(game, "Cy");
		advance(game);
		answer(game, bo, "a");

		advance(game);

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(bo.points).isEqualTo(1000);
		assertThat(view(game, cy).result()).isEqualTo(new GameState.Result(0, 0, 1000));
	}

	@Test
	void removingTheLastOneWaitedForClosesAQuestionWithoutALimit() {
		Game game = game(Timing.NONE);
		Player bo = join(game, "Bo");
		Player cy = join(game, "Cy");
		Player di = join(game, "Di");
		advance(game);
		answer(game, bo, "a");
		sleep(cy);

		games.removePlayer(game.pin, game.host.token, di.id);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		games.removePlayer(game.pin, game.host.token, cy.id);

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(bo.points).isEqualTo(1000);
	}

	@Test
	void withoutALimitALatePlayerIsNotWaitedFor() {
		Game game = game(Timing.NONE, Timing.NONE);
		Player bo = join(game, "Bo");
		Player cy = join(game, "Cy");
		advance(game);
		answer(game, bo, "a");
		Player late = join(game, "Late");

		assertThat(view(game, game.host).answers().expected()).isEqualTo(2);
		assertThatThrownBy(() -> answer(game, late, "a")).isInstanceOfSatisfying(ApiException.class,
				refused -> assertThat(refused.code()).isEqualTo(ErrorCode.NOT_PLAYING));
		answer(game, cy, "a");
		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);

		// From the next question on, waited for as anyone.
		advance(game);
		advance(game);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		answer(game, bo, "a");
		answer(game, cy, "a");
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		answer(game, late, "a");
		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
	}

	@Test
	void withoutTheHostAQuestionWithoutALimitClosesOnceAllHaveAnswered() {
		Game game = game(Timing.NONE);
		Player bo = join(game, "Bo");
		advance(game);
		games.disconnected("host");
		tickAfter(AGES);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);

		answer(game, bo, "a");

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(bo.points).isEqualTo(1000);
	}

	@Test
	void aQuestionLeftOpenByAGoneHostGivesNoPoints() {
		Game game = game(UUID.randomUUID(), Timing.LIMIT, Timing.NONE);
		Player bo = join(game, "Bo");
		Player cy = join(game, "Cy");
		advance(game);
		answer(game, bo, "a");
		answer(game, cy, "a");
		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		advance(game);
		assertThat(game.phase).isEqualTo(LEADERBOARD);
		advance(game);
		answer(game, bo, "a");
		games.disconnected("host");

		tickAfter(GameService.HOST_ABSENCE);

		assertThat(store.all()).isEmpty();
		assertThat(saved).singleElement().satisfies(result -> {
			assertThat(result.questionsClosed()).isOne();
			assertThat(result.players()).extracting(FinishedGame.Player::points).containsExactly(1000, 1000);
		});
	}

	@Test
	void aSavedGameKeepsTheTimingOfEveryQuestion() {
		Game played = game(UUID.randomUUID(), Timing.SPEED, Timing.LIMIT, Timing.NONE);
		join(played, "Bo");
		advance(played);
		advance(played);
		games.finish(played.pin, played.host.token);

		assertThat(saved).singleElement()
				.satisfies(result -> assertThat(result.questions()).extracting(FinishedGame.Question::timing)
						.containsExactly(Timing.SPEED, Timing.LIMIT, Timing.NONE));
	}

	@Test
	void allAnsweringAtTheSameInstantCloseAQuestionWithoutALimitOnce() throws Exception {
		Game game = game(Timing.NONE);
		List<Player> players = IntStream.range(0, 100).mapToObj(i -> join(game, "p" + i)).toList();
		advance(game);
		// Half of them are asleep by now, and answer all the same.
		players.subList(0, 50).forEach(player -> games.disconnected(player.token));
		tickAfter(GameService.PLAYER_GRACE);

		var start = new CountDownLatch(1);
		try (var threads = Executors.newFixedThreadPool(32)) {
			var sent = players.stream().<Future<?>>map(player -> threads.submit(() -> {
				start.await();
				games.answer(game.pin, player.token, 1, Games.json("{\"selected\":[\"a\"]}"));
				return null;
			})).toList();
			start.countDown();
			for (Future<?> one : sent) {
				one.get();
			}
		}

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(players).allSatisfy(player -> assertThat(player.points).isEqualTo(1000));
	}
}
