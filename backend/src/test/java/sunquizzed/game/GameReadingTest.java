package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static sunquizzed.game.GameState.Phase.FINISHED;
import static sunquizzed.game.GameState.Phase.LEADERBOARD;
import static sunquizzed.game.GameState.Phase.LOBBY;
import static sunquizzed.game.GameState.Phase.QUESTION_CLOSED;
import static sunquizzed.game.GameState.Phase.QUESTION_OPEN;
import static sunquizzed.game.GameState.Phase.QUESTION_READING;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.questiontype.TestQuestionTypes;

/** The time in which a question is shown without its options, with a clock that the test turns. */
class GameReadingTest {

	private static final Duration READING = Duration.ofSeconds(3);
	private static final Duration LIMIT = Duration.ofSeconds(20);
	private static final String RIGHT = "{\"k1\":[\"a\"]}";

	private final MutableClock clock = new MutableClock();
	private final InMemoryGameStore store = new InMemoryGameStore();
	private final Recorder publisher = new Recorder();
	private final GameService games = new GameService(store, publisher, new PinThrottle(clock), clock,
			TestQuestionTypes.create(), finished -> { });

	/** A participant with one connection, which is the token. */
	private record Seat(String token, Player player) {
	}

	private Game open(int questions) {
		Game game = games.create(Games.quiz(questions, (int) READING.toSeconds()));
		games.connect("host", game.host.token);
		return game;
	}

	private Seat join(Game game, String nickname) {
		String token = games.join(game.pin, UUID.randomUUID(), nickname, "10.0.0.1");
		games.connect(token, token);
		return new Seat(token, (Player) store.findByToken(token).orElseThrow());
	}

	private void advance(Game game, GameState.Phase from, int questionNumber) {
		games.advance(game.pin, game.host.token, from, questionNumber);
	}

	private void answer(Game game, Seat seat, int questionNumber, String answer) {
		games.answer(game.pin, seat.token(), questionNumber, Games.json(answer));
	}

	private void tickAfter(Duration time) {
		clock.advance(time);
		games.tick();
	}

	private GameState view(Game game, Participant participant) {
		return new GameViews(game, TestQuestionTypes.create(), clock.instant()).of(participant);
	}

	private GameState lastSentTo(Participant participant) {
		return publisher.to(participant).getLast();
	}

	private static void assertRefused(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOfSatisfying(ApiException.class,
				refused -> assertThat(refused.code()).isEqualTo(code));
	}

	/** Neither the options nor anything that tells of them. */
	private void assertOnlyTheContent(GameState state, long readingLeft) {
		assertThat(state.state()).isEqualTo(QUESTION_READING);
		assertThat(state.question().design().at("/rows/0/0/blocks/0/text").asString()).isEqualTo("Capitals?");
		assertThat(state.question().design().at("/rows/1/0/blocks/0"))
				.isEqualTo(Games.json("{\"id\":\"a\",\"block\":\"text\",\"hidden\":true}"));
		assertThat(state.question().timeLeftMillis()).isNull();
		assertThat(state.question().readingTimeMillis()).isEqualTo(READING.toMillis());
		assertThat(state.question().readingTimeLeftMillis()).isEqualTo(readingLeft);
		assertThat(state.question().timeLimitMillis()).isEqualTo(LIMIT.toMillis());
		assertThat(state.solution()).isNull();
		assertThat(state.result()).isNull();
		assertThat(state.answer()).isNull();
		assertThat(state.leaderboard()).isNull();
		if (state.answers() != null) {
			assertThat(state.answers().counts()).isNull();
		}
		assertThat(Games.JSON.writeValueAsString(state)).doesNotContain("Oslo", "right");
	}

	@Test
	void theContentIsShownFirstAndTheClockStartsWithTheOptions() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		join(game, "Cy");

		advance(game, LOBBY, 0);

		assertOnlyTheContent(lastSentTo(bo.player()), 3000);
		assertOnlyTheContent(lastSentTo(game.host), 3000);
		assertThat(lastSentTo(bo.player()).playing()).isTrue();

		long revision = game.revision;
		tickAfter(READING.minusMillis(1));
		assertThat(game.phase).isEqualTo(QUESTION_READING);
		assertThat(game.revision).isEqualTo(revision);
		tickAfter(Duration.ofMillis(1));

		for (Participant participant : List.of(bo.player(), game.host)) {
			GameState open = lastSentTo(participant);
			assertThat(open.state()).isEqualTo(QUESTION_OPEN);
			assertThat(open.question().design().at("/rows/1/0/blocks").valueStream()
					.filter(block -> block.has("text"))).hasSize(3);
			assertThat(open.question().timeLeftMillis()).isEqualTo(LIMIT.toMillis());
			assertThat(open.question().readingTimeMillis()).isNull();
			assertThat(open.question().readingTimeLeftMillis()).isNull();
		}
	}

	@Test
	void pointsAndTheClosingByTimeCountFromWhenTheOptionsWereShown() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		Seat cy = join(game, "Cy");
		advance(game, LOBBY, 0);
		// The ticker is late: the time from the end of the reading to it is not the players' loss.
		tickAfter(READING.plusSeconds(1));

		answer(game, bo, 1, RIGHT);
		clock.advance(LIMIT.dividedBy(2));
		answer(game, cy, 1, "{\"k1\":[\"b\"]}");

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(bo.player().points).isEqualTo(1000);
		assertThat(bo.player().answers.get(1).elapsed()).isZero();
		assertThat(cy.player().answers.get(1).elapsed()).isEqualTo(LIMIT.dividedBy(2));
	}

	@Test
	void theTimeLimitDoesNotIncludeTheReading() {
		Game game = open(1);
		join(game, "Bo");
		advance(game, LOBBY, 0);
		tickAfter(READING);

		tickAfter(LIMIT.plus(GameService.CLOSING_DELAY).minusMillis(1));
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		tickAfter(Duration.ofMillis(1));
		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
	}

	@Test
	void anAnswerDuringTheReadingIsRefusedAndNotStoredAlsoOnceItsTimeIsUp() {
		Game game = open(2);
		Seat bo = join(game, "Bo");
		join(game, "Cy");
		advance(game, LOBBY, 0);

		assertRefused(() -> answer(game, bo, 1, RIGHT), ErrorCode.QUESTION_CLOSED);
		// An invalid one is refused for the same reason, so it tells nothing of the options.
		assertRefused(() -> answer(game, bo, 1, "{\"k1\":[\"z\"]}"), ErrorCode.QUESTION_CLOSED);
		clock.advance(READING.plusSeconds(1));
		// Nobody has the options before the ticker has shown them, and no answer does that.
		assertRefused(() -> answer(game, bo, 1, RIGHT), ErrorCode.QUESTION_CLOSED);

		assertThat(game.phase).isEqualTo(QUESTION_READING);
		assertThat(bo.player().answers).isEmpty();
		games.tick();
		answer(game, bo, 1, RIGHT);
		assertThat(bo.player().answers).containsOnlyKeys(1);
	}

	@Test
	void advancingDuringTheReadingNeitherClosesTheQuestionNorCutsTheReadingShort() {
		Game game = open(2);
		join(game, "Bo");
		advance(game, LOBBY, 0);
		long revision = game.revision;

		for (GameState.Phase from : GameState.Phase.values()) {
			assertRefused(() -> advance(game, from, 1), ErrorCode.GAME_MOVED_ON);
		}
		assertRefused(() -> advance(game, LOBBY, 0), ErrorCode.GAME_MOVED_ON);
		clock.advance(READING.plusSeconds(1));
		assertRefused(() -> advance(game, QUESTION_READING, 1), ErrorCode.GAME_MOVED_ON);

		assertThat(game.phase).isEqualTo(QUESTION_READING);
		assertThat(game.revision).isEqualTo(revision);
		games.tick();
		// Sent on the reading screen, and late: the question stays open.
		assertRefused(() -> advance(game, QUESTION_READING, 1), ErrorCode.GAME_MOVED_ON);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
	}

	@Test
	void everyQuestionIsReadFirst() {
		Game game = open(2);
		Seat bo = join(game, "Bo");
		advance(game, LOBBY, 0);
		tickAfter(READING);
		answer(game, bo, 1, RIGHT);
		advance(game, QUESTION_CLOSED, 1);
		advance(game, LEADERBOARD, 1);

		assertOnlyTheContent(lastSentTo(bo.player()), 3000);
		assertThat(lastSentTo(bo.player()).questionNumber()).isEqualTo(2);
		assertThat(lastSentTo(bo.player()).me().points()).isEqualTo(1000);
		// A retry of the answer to the question before is still taken.
		answer(game, bo, 1, RIGHT);
	}

	@Test
	void reconnectingDuringTheReadingGivesTheContentAndTheTimeThatIsLeft() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		advance(game, LOBBY, 0);
		games.disconnected(bo.token());
		games.disconnected("host");
		clock.advance(Duration.ofSeconds(1));

		games.connect("bo-again", bo.token());
		games.subscribed("bo-again");
		games.connect("host-again", game.host.token);
		games.subscribed("host-again");

		assertThat(publisher.states).filteredOn(sent -> sent.sessionId() != null)
				.hasSize(2)
				.allSatisfy(sent -> assertOnlyTheContent(sent.state(), 2000));
		tickAfter(Duration.ofSeconds(2));
		assertThat(lastSentTo(bo.player()).state()).isEqualTo(QUESTION_OPEN);
	}

	@Test
	void whoJoinsDuringTheReadingTakesPartFromTheNextQuestion() {
		Game game = open(2);
		join(game, "Bo");
		advance(game, LOBBY, 0);

		Seat late = join(game, "Late");
		games.subscribed(late.token());

		assertOnlyTheContent(publisher.states.getLast().state(), 3000);
		assertThat(publisher.states.getLast().state().playing()).isFalse();
		assertThat(view(game, game.host).playerCount()).isEqualTo(2);
		assertThat(view(game, game.host).answers().expected()).isEqualTo(1);
		tickAfter(READING);
		assertRefused(() -> answer(game, late, 1, RIGHT), ErrorCode.NOT_PLAYING);
	}

	@Test
	void removingPlayersDuringTheReadingLeavesItAsItWas() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		Seat cy = join(game, "Cy");
		advance(game, LOBBY, 0);

		games.removePlayer(game.pin, game.host.token, bo.player().id);
		games.removePlayer(game.pin, game.host.token, cy.player().id);

		assertThat(game.phase).isEqualTo(QUESTION_READING);
		assertThat(lastSentTo(game.host).playerCount()).isZero();
		assertThat(publisher.refusals).contains(bo.token() + " player_removed");
		assertRefused(() -> answer(game, bo, 1, RIGHT), ErrorCode.PLAYER_REMOVED);
		tickAfter(READING);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
	}

	@Test
	void endingTheGameDuringTheReadingGivesNoPointsAndNeverShowsTheOptions() {
		Game game = open(2);
		Seat bo = join(game, "Bo");
		advance(game, LOBBY, 0);

		games.finish(game.pin, game.host.token);
		tickAfter(READING);

		assertThat(game.phase).isEqualTo(FINISHED);
		assertThat(lastSentTo(bo.player()).question()).isNull();
		assertThat(lastSentTo(bo.player()).leaderboard()).containsExactly(new GameState.Standing(1, "Bo", 0, 0));
		assertThat(publisher.states).noneMatch(sent -> sent.state().state() == QUESTION_OPEN);
		assertRefused(() -> answer(game, bo, 1, RIGHT), ErrorCode.QUESTION_CLOSED);
	}

	@Test
	void anAbandonedGameIsRemovedAlsoDuringTheReading() {
		Game game = open(1);
		join(game, "Bo");
		advance(game, LOBBY, 0);
		games.disconnected("host");

		tickAfter(GameService.HOST_ABSENCE);

		assertThat(store.all()).isEmpty();
		assertThat(publisher.states).noneMatch(sent -> sent.state().state() == QUESTION_OPEN);
	}

	@Test
	void theEndOfTheReadingRacingAnswersAndTheHostShowsTheOptionsOnceAndNeverClosesEarly() throws Exception {
		for (int round = 0; round < 100; round++) {
			Game game = open(1);
			Seat bo = join(game, "Bo");
			join(game, "Cy");
			advance(game, LOBBY, 0);
			clock.advance(READING);
			long revision = game.revision;

			var start = new CountDownLatch(1);
			List<Future<String>> results;
			try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
				results = IntStream.range(0, 12).mapToObj(i -> threads.submit(() -> {
					start.await();
					try {
						switch (i % 3) {
							case 0 -> games.tick();
							case 1 -> answer(game, bo, 1, RIGHT);
							default -> advance(game, QUESTION_READING, 1);
						}
						return "ok";
					}
					catch (ApiException refused) {
						return refused.code().code();
					}
				})).toList();
				start.countDown();
			}

			for (int i = 0; i < results.size(); i++) {
				switch (i % 3) {
					case 0 -> assertThat(results.get(i).get()).isEqualTo("ok");
					case 1 -> assertThat(results.get(i).get()).isIn("ok", "question_closed");
					default -> assertThat(results.get(i).get()).isEqualTo("game_moved_on");
				}
			}
			assertThat(game.phase).isEqualTo(QUESTION_OPEN);
			// One step for the options, and at most one for the answer.
			assertThat(game.revision - revision).isEqualTo(bo.player().answers.isEmpty() ? 1 : 2);
			games.finish(game.pin, game.host.token);
			publisher.states.clear();
		}
	}

	@Test
	void anAnswerThatArrivedBeforeTheOptionsWereShownIsRefusedAfterWaitingForThem() throws Exception {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		advance(game, LOBBY, 0);
		clock.advance(READING.minusMillis(1));

		Thread sender;
		var outcome = new java.util.concurrent.CompletableFuture<ErrorCode>();
		game.lock.lock();
		try {
			sender = Thread.ofPlatform().start(() -> {
				try {
					answer(game, bo, 1, RIGHT);
					outcome.complete(null);
				}
				catch (ApiException refused) {
					outcome.complete(refused.code());
				}
			});
			// It has read its arrival time once it waits for the lock.
			while (!game.lock.hasQueuedThread(sender)) {
				Thread.onSpinWait();
			}
			clock.advance(Duration.ofMillis(1));
			games.tick();
			assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		}
		finally {
			game.lock.unlock();
		}
		sender.join();

		assertThat(outcome.get()).isEqualTo(ErrorCode.QUESTION_CLOSED);
		assertThat(bo.player().answers).isEmpty();
	}

	@Test
	void aClockSetBackRefusesNoAnswerToAnOpenQuestionAndAllowsNoneDuringTheReading() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		join(game, "Cy");
		advance(game, LOBBY, 0);
		clock.advance(Duration.ofMinutes(-1));
		assertRefused(() -> answer(game, bo, 1, RIGHT), ErrorCode.QUESTION_CLOSED);
		tickAfter(Duration.ofMinutes(1).plus(READING));
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);

		clock.advance(Duration.ofMinutes(-1));
		answer(game, bo, 1, RIGHT);

		assertThat(bo.player().answers.get(1).elapsed()).isZero();
		games.finish(game.pin, game.host.token);
	}

	@Test
	void eachQuestionHasItsOwnReadingTimeAlsoNone() {
		var quiz = new QuizCopy(UUID.randomUUID(), 1, "q", QuizCopy.Playback.HOST, List.of(Games.question(10, "[\"a\"]"),
				Games.question(0, "[\"a\"]"), Games.question(1, "[\"a\"]")));
		Game game = games.create(quiz);
		games.connect("host", game.host.token);
		join(game, "Bo");

		advance(game, LOBBY, 0);
		assertThat(view(game, game.host).question().readingTimeLeftMillis()).isEqualTo(10_000);
		tickAfter(Duration.ofSeconds(10).minusMillis(1));
		assertThat(game.phase).isEqualTo(QUESTION_READING);
		tickAfter(Duration.ofMillis(1));
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		advance(game, QUESTION_OPEN, 1);
		advance(game, QUESTION_CLOSED, 1);

		advance(game, LEADERBOARD, 1);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		assertThat(view(game, game.host).question().design().at("/rows/1/0/blocks/0").has("text")).isTrue();
		advance(game, QUESTION_OPEN, 2);
		advance(game, QUESTION_CLOSED, 2);

		advance(game, LEADERBOARD, 2);
		assertThat(game.phase).isEqualTo(QUESTION_READING);
		tickAfter(Duration.ofSeconds(1));
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
	}
}
