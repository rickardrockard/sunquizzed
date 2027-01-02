package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static sunquizzed.game.GameState.Phase.FINISHED;
import static sunquizzed.game.GameState.Phase.LEADERBOARD;
import static sunquizzed.game.GameState.Phase.LOBBY;
import static sunquizzed.game.GameState.Phase.QUESTION_CLOSED;
import static sunquizzed.game.GameState.Phase.QUESTION_OPEN;

import java.time.Duration;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.quiz.QuizCopy;

/** The steps of a game, its answers and its points, with a clock that the test turns. */
@ExtendWith(OutputCaptureExtension.class)
class GameFlowTest {

	private static final Duration LIMIT = Duration.ofSeconds(20);
	/** From the opening of a question to its closing by time. */
	private static final Duration DEADLINE = LIMIT.plus(GameService.CLOSING_DELAY);
	private static final String RIGHT = "{\"k1\":[\"a\"]}";
	private static final String WRONG = "{\"k1\":[\"b\"]}";

	private final MutableClock clock = new MutableClock();
	private final InMemoryGameStore store = new InMemoryGameStore();
	private final Recorder publisher = new Recorder();
	private final PinThrottle throttle = new PinThrottle(clock);
	private final GameService games = new GameService(store, publisher, throttle, clock,
			TestQuestionTypes.create(), finished -> { });

	/** A participant with one connection, unless the test closes it. */
	private record Seat(String token, Player player) {
	}

	private Game open(int questions) {
		return open(Games.quiz(questions));
	}

	private Game open(QuizCopy quiz) {
		Game game = games.create(quiz);
		games.connect("host-" + game.pin, game.host.token);
		return game;
	}

	private Seat join(Game game, String nickname) {
		String token = games.join(game.pin, UUID.randomUUID(), nickname, "10.0.0.1 " + nickname);
		games.connect(token, token);
		return new Seat(token, (Player) store.findByToken(token).orElseThrow());
	}

	private List<Seat> join(Game game, int players) {
		return IntStream.range(0, players).mapToObj(i -> join(game, "p" + i)).toList();
	}

	private void advance(Game game) {
		games.advance(game.pin, game.host.token, game.phase, game.questionNumber);
	}

	private void answer(Game game, Seat seat, int questionNumber, String answer) {
		games.answer(game.pin, seat.token(), questionNumber, answer == null ? null : Games.json(answer));
	}

	private GameState view(Game game, Participant participant) {
		return new GameViews(game, TestQuestionTypes.create(), clock.instant()).of(participant);
	}

	private GameState view(Game game, Seat seat) {
		return view(game, seat.player());
	}

	private static void assertRefused(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOfSatisfying(ApiException.class,
				refused -> assertThat(refused.code()).isEqualTo(code));
	}

	/** Every step but the one after the current state is refused. */
	private void assertOnlyTheNextStepIsAllowed(Game game) {
		long revision = game.revision;
		for (GameState.Phase from : GameState.Phase.values()) {
			for (int number = -1; number <= game.questions.size() + 1; number++) {
				if (from != game.phase || number != game.questionNumber || from == FINISHED) {
					int named = number;
					assertRefused(() -> games.advance(game.pin, game.host.token, from, named),
							ErrorCode.GAME_MOVED_ON);
				}
			}
		}
		assertThat(game.revision).isEqualTo(revision);
	}

	// Steps

	@Test
	void theHostRunsAGameFromTheLobbyToTheEnd() {
		Game game = open(2);
		Seat bo = join(game, "Bo");
		join(game, "Cy");
		var steps = new ArrayList<String>();

		while (game.phase != FINISHED) {
			assertOnlyTheNextStepIsAllowed(game);
			advance(game);
			steps.add(game.phase + " " + game.questionNumber);
		}
		assertOnlyTheNextStepIsAllowed(game);

		assertThat(steps).containsExactly("QUESTION_OPEN 1", "QUESTION_CLOSED 1", "LEADERBOARD 1",
				"QUESTION_OPEN 2", "QUESTION_CLOSED 2", "FINISHED 2");
		assertThat(publisher.to(bo.player())).extracting(GameState::state)
				.endsWith(QUESTION_OPEN, QUESTION_CLOSED, LEADERBOARD, QUESTION_OPEN, QUESTION_CLOSED, FINISHED);
		assertThat(publisher.to(game.host)).extracting(GameState::revision).isSorted().doesNotHaveDuplicates();
	}

	@Test
	void aGameWithoutPlayersCannotStartButItCanGoOnWithoutThem() {
		Game game = open(2);
		assertRefused(() -> advance(game), ErrorCode.NO_PLAYERS);
		Seat bo = join(game, "Bo");
		games.removePlayer(game.pin, game.host.token, bo.player().id);
		assertRefused(() -> advance(game), ErrorCode.NO_PLAYERS);

		Seat cy = join(game, "Cy");
		advance(game);
		games.removePlayer(game.pin, game.host.token, cy.player().id);
		// Nobody to wait for, but no answers either: it closes by time.
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		clock.advance(DEADLINE);
		games.tick();
		advance(game);
		advance(game);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		assertThat(game.questionNumber).isEqualTo(2);
	}

	@Test
	void finishingWorksInEveryStateAndAnOpenQuestionGivesNoPoints() {
		// Without a reading time there is no reading; GameReadingTest ends a game during one.
		for (GameState.Phase at : EnumSet.complementOf(EnumSet.of(GameState.Phase.QUESTION_READING))) {
			// With a page between the questions where that is the state to end in.
			Game game = at == GameState.Phase.PAGE ? open(Games.paged(2, 1)) : open(2);
			Seat bo = join(game, "Bo");
			join(game, "Cy");
			while (game.phase != at) {
				if (game.phase == QUESTION_OPEN) {
					answer(game, bo, game.questionNumber, RIGHT);
				}
				advance(game);
				if (at == FINISHED && game.phase == QUESTION_CLOSED) {
					break;
				}
			}
			if (at == QUESTION_OPEN) {
				answer(game, bo, 1, RIGHT);
			}

			games.finish(game.pin, game.host.token);
			long revision = game.revision;
			games.finish(game.pin, game.host.token);

			assertThat(game.revision).isEqualTo(revision);
			GameState state = view(game, bo);
			assertThat(state.state()).isEqualTo(FINISHED);
			assertThat(state.me().points()).as(at.name()).isEqualTo(at == LOBBY || at == QUESTION_OPEN ? 0 : 1000);
			// The question is gone, the leaderboard is there.
			assertThat(state.question()).isNull();
			assertThat(state.solution()).isNull();
			assertThat(state.playing()).isNull();
			assertThat(state.answer()).isNull();
			assertThat(state.result()).isNull();
			assertThat(state.leaderboard()).hasSize(2);
		}
	}

	@Test
	void finishingAnOpenQuestionShowsNoGainFromTheOneBefore() {
		Game game = open(2);
		Seat bo = join(game, "Bo");
		advance(game);
		answer(game, bo, 1, RIGHT);
		advance(game);
		advance(game);

		games.finish(game.pin, game.host.token);

		assertThat(view(game, bo).leaderboard()).containsExactly(new GameState.Standing(1, "Bo", 1000, 0));
	}

	@Test
	void onlyTheHostSteersAndOnlyPlayersAnswer() {
		Game game = open(1);
		Game other = open(1);
		Seat bo = join(game, "Bo");
		Seat cy = join(game, "Cy");

		assertRefused(() -> games.advance(game.pin, bo.token(), LOBBY, 0), ErrorCode.NOT_ALLOWED);
		assertRefused(() -> games.finish(game.pin, bo.token()), ErrorCode.NOT_ALLOWED);
		for (String token : new String[] { null, "guess", other.host.token }) {
			assertRefused(() -> games.advance(game.pin, token, LOBBY, 0), ErrorCode.GAME_NOT_FOUND);
			assertRefused(() -> games.finish(game.pin, token), ErrorCode.GAME_NOT_FOUND);
			assertRefused(() -> games.answer(game.pin, token, 1, Games.json(RIGHT)), ErrorCode.GAME_NOT_FOUND);
		}
		assertRefused(() -> games.answer(other.pin, bo.token(), 1, Games.json(RIGHT)), ErrorCode.GAME_NOT_FOUND);
		advance(game);
		assertRefused(() -> games.answer(game.pin, game.host.token, 1, Games.json(RIGHT)), ErrorCode.NOT_ALLOWED);
		games.removePlayer(game.pin, game.host.token, cy.player().id);
		assertRefused(() -> answer(game, cy, 1, RIGHT), ErrorCode.PLAYER_REMOVED);
		assertRefused(() -> games.advance(game.pin, cy.token(), QUESTION_OPEN, 1), ErrorCode.PLAYER_REMOVED);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		assertThat(view(game, bo).answer()).isNull();
	}

	// Time

	@Test
	void aQuestionClosesASecondAfterItsTimeLimitAlsoWithoutTheHost() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		advance(game);
		games.disconnected("host-" + game.pin);

		clock.advance(Duration.ofSeconds(5));
		assertThat(view(game, bo).question().timeLeftMillis()).isEqualTo(15_000);
		clock.advance(DEADLINE.minusSeconds(5).minusMillis(1));
		games.tick();
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		assertThat(view(game, bo).question().timeLeftMillis()).isZero();
		clock.advance(Duration.ofMillis(1));
		games.tick();

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(publisher.to(bo.player()).getLast()).satisfies(state -> {
			assertThat(state.state()).isEqualTo(QUESTION_CLOSED);
			assertThat(state.question().timeLeftMillis()).isNull();
			assertThat(state.result()).isEqualTo(new GameState.Result(0, 0, 1000));
		});
	}

	@Test
	void answersAreTimedByArrivalAlsoBeforeTheTickerHasSeenTheTime() {
		Game game = open(1);
		List<Seat> seats = join(game, 5);
		advance(game);

		answer(game, seats.get(0), 1, RIGHT);
		clock.advance(Duration.ofSeconds(10));
		answer(game, seats.get(1), 1, RIGHT);
		clock.advance(DEADLINE.minusSeconds(10).minusMillis(1));
		answer(game, seats.get(2), 1, RIGHT);
		clock.advance(Duration.ofMillis(1));
		// No tick: the late answer itself finds the question closed.
		assertRefused(() -> answer(game, seats.get(3), 1, RIGHT), ErrorCode.QUESTION_CLOSED);

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(seats).extracting(seat -> seat.player().points).containsExactly(1000, 750, 500, 0, 0);
		assertThat(publisher.to(game.host).getLast().state()).isEqualTo(QUESTION_CLOSED);
	}

	@Test
	void aStepThatComesAfterTheTimeIsUpFindsTheQuestionClosed() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		join(game, "Cy");
		advance(game);
		answer(game, bo, 1, RIGHT);
		clock.advance(DEADLINE);

		assertRefused(() -> games.advance(game.pin, game.host.token, QUESTION_OPEN, 1), ErrorCode.GAME_MOVED_ON);
		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(publisher.to(bo.player()).getLast().state()).isEqualTo(QUESTION_CLOSED);

		Game other = open(1);
		Seat di = join(other, "Di");
		join(other, "Ed");
		advance(other);
		answer(other, di, 1, RIGHT);
		clock.advance(DEADLINE);
		games.finish(other.pin, other.host.token);
		assertThat(di.player().points).isEqualTo(1000);
	}

	@Test
	void anAnswerIsTimedByItsArrivalAndNotByWhenItGetsItsTurn() throws Exception {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		join(game, "Cy");
		advance(game);
		var answering = new Thread(() -> answer(game, bo, 1, RIGHT));

		game.lock.lock();
		try {
			answering.start();
			long patience = System.nanoTime() + Duration.ofSeconds(10).toNanos();
			while (!game.lock.hasQueuedThread(answering)) {
				assertThat(System.nanoTime()).as("the answer waits for the lock").isLessThan(patience);
				Thread.onSpinWait();
			}
			clock.advance(Duration.ofSeconds(10));
		}
		finally {
			game.lock.unlock();
		}
		answering.join();

		assertThat(bo.player().answers.get(1).elapsed()).isZero();
	}

	// A game that fails

	@Test
	void aGameThatFailsDoesNotHoldUpTheOthers(CapturedOutput output) {
		List<Game> healthy = IntStream.range(0, 12).mapToObj(i -> open(1)).toList();
		List<Game> broken = IntStream.range(0, 2).mapToObj(i -> openBroken()).toList();
		var all = new ArrayList<>(healthy);
		all.addAll(broken);
		all.forEach(game -> join(game, "Bo"));
		// One who does not answer, so that the broken question is judged only when time is up.
		broken.forEach(game -> join(game, "Cy"));
		all.forEach(this::advance);
		broken.forEach(this::playToTheBrokenQuestion);
		broken.forEach(game -> games.answer(game.pin, game.players.values().iterator().next().token, 2,
				Games.json(RIGHT)));
		assertThatThrownBy(() -> throttle.lookUp("guesser", java.util.Optional::empty))
				.isInstanceOf(ApiException.class);
		clock.advance(PinThrottle.WINDOW);

		for (int i = 0; i < 5; i++) {
			games.tick();
		}

		assertThat(healthy).extracting(game -> game.phase).containsOnly(QUESTION_CLOSED);
		assertThat(broken).extracting(game -> game.phase).containsOnly(QUESTION_OPEN);
		assertThat(throttle.addresses()).isZero();
		// Once for each broken game, not at every tick.
		assertThat(output.getAll().split("A game failed", -1)).hasSize(broken.size() + 1);
	}

	@Test
	void theHostCanEndAGameWithAQuestionThatCannotBeJudged() {
		for (boolean timeIsUp : new boolean[] { false, true }) {
			Game game = openBroken();
			Seat bo = join(game, "Bo");
			Seat cy = join(game, "Cy");
			advance(game);
			playToTheBrokenQuestion(game);
			answer(game, bo, 2, RIGHT);
			if (timeIsUp) {
				clock.advance(DEADLINE);
			}
			else {
				// The last answer closes the question, which fails; the answer itself is kept.
				assertThatThrownBy(() -> answer(game, cy, 2, RIGHT)).isInstanceOf(tools.jackson.databind.exc.JsonNodeException.class);
				assertThat(cy.player().answers).containsKey(2);
			}

			games.finish(game.pin, game.host.token);

			assertThat(game.phase).isEqualTo(FINISHED);
			assertThat(publisher.to(game.host).getLast().state()).isEqualTo(FINISHED);
			assertThat(publisher.to(bo.player()).getLast().leaderboard())
					.containsExactly(new GameState.Standing(1, "Bo", 1000, 0),
							new GameState.Standing(1, "Cy", 1000, 0));
		}
	}

	/** A game whose second question cannot be judged. */
	private Game openBroken() {
		Game game = games.create(Games.quizThatBreaks());
		games.connect("host-" + game.pin, game.host.token);
		return game;
	}

	/** From the open first question, answered by all, to the open second one. */
	private void playToTheBrokenQuestion(Game game) {
		List.copyOf(game.players.values()).forEach(
				player -> games.answer(game.pin, player.token, 1, Games.json(RIGHT)));
		advance(game);
		advance(game);
	}

	// Answers

	@Test
	void anAnswerIsFinalAndTheSameOneIsAlwaysAcceptedAgain() {
		Game game = open(2);
		Seat bo = join(game, "Bo");
		Seat cy = join(game, "Cy");
		assertRefused(() -> answer(game, bo, 1, RIGHT), ErrorCode.QUESTION_CLOSED);
		advance(game);

		answer(game, bo, 1, "{\"k1\":[\"b\",\"a\"]}");
		long revision = game.revision;
		answer(game, bo, 1, "{\"k1\":[\"a\",\"b\"]}");

		assertThat(game.revision).isEqualTo(revision);
		assertRefused(() -> answer(game, bo, 1, RIGHT), ErrorCode.ALREADY_ANSWERED);
		assertRefused(() -> answer(game, bo, 1, "{\"k1\":[]}"), ErrorCode.ALREADY_ANSWERED);
		assertRefused(() -> answer(game, bo, 1, null), ErrorCode.ALREADY_ANSWERED);
		assertRefused(() -> answer(game, cy, 2, RIGHT), ErrorCode.QUESTION_CLOSED);
		assertRefused(() -> answer(game, cy, 0, RIGHT), ErrorCode.QUESTION_CLOSED);
		assertRefused(() -> answer(game, cy, 3, RIGHT), ErrorCode.QUESTION_CLOSED);

		// Whatever happens to the game, a retry after a lost response is accepted.
		while (game.phase != FINISHED) {
			advance(game);
			answer(game, bo, 1, "{\"k1\":[\"a\",\"b\"]}");
			assertRefused(() -> answer(game, bo, 1, RIGHT), ErrorCode.ALREADY_ANSWERED);
			// Without a stored answer, the state is checked before the answer.
			if (game.phase != QUESTION_OPEN) {
				assertRefused(() -> answer(game, cy, game.questionNumber, "{}"), ErrorCode.QUESTION_CLOSED);
			}
		}
	}

	@Test
	void anInvalidAnswerIsRefusedAndNotStored() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		advance(game);
		Seat late = join(game, "late");

		for (String answer : new String[] { null, "null", "{}", "{\"k1\":[]}", "{\"k1\":[\"z\"]}",
				"{\"k1\":[\"a\",\"a\"]}", "{\"k1\":[null]}" }) {
			assertThatThrownBy(() -> answer(game, bo, 1, answer)).as(answer)
					.isInstanceOf(ValidationFailedException.class);
			// Not taking part comes before what is wrong with the answer.
			assertRefused(() -> answer(game, late, 1, answer), ErrorCode.NOT_PLAYING);
		}
		assertRefused(() -> answer(game, bo, 1, "{\"k1\":\"a\"}"), ErrorCode.MALFORMED_REQUEST);
		assertThat(bo.player().answers).isEmpty();
		assertThat(late.player().answers).isEmpty();
		answer(game, bo, 1, RIGHT);
	}

	@Test
	void aPlayerWhoJoinsDuringAQuestionTakesPartFromTheNext() {
		Game game = open(2);
		Seat bo = join(game, "Bo");
		advance(game);
		Seat late = join(game, "late");

		assertThat(view(game, late).playing()).isFalse();
		assertThat(view(game, late).question()).isNotNull();
		assertThat(view(game, game.host).answers().expected()).isEqualTo(1);
		answer(game, bo, 1, RIGHT);
		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(view(game, late).result()).isNull();
		advance(game);
		advance(game);
		assertThat(view(game, late).playing()).isTrue();
		assertThat(view(game, game.host).answers().expected()).isEqualTo(2);
	}

	// What is shown

	@Test
	void nothingSecretIsSentBeforeTheQuestionCloses() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		Seat cy = join(game, "Cy");
		join(game, "Di");
		advance(game);
		answer(game, bo, 1, "{\"k1\":[\"a\",\"c\"]}");
		games.subscribed(cy.token());
		games.tick();

		assertThat(publisher.states).filteredOn(sent -> sent.state().state() == QUESTION_OPEN)
				.isNotEmpty()
				.allSatisfy(sent -> {
					String json = Games.JSON.writeValueAsString(sent.state());
					assertThat(json).doesNotContain("right", "solution", "counts", "result", "leaderboard");
					if (sent.to() != bo.player()) {
						assertThat(json).doesNotContain("\"answer\"");
					}
					if (sent.to() != game.host) {
						assertThat(json).doesNotContain("\"answers\"", "Bo\",\"connected");
					}
				});
		assertThat(view(game, cy).question().design()).isEqualTo(Games.json("""
				{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"Capitals?"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"Oslo"},{"id":"b","block":"text","text":"Bergen"},
				    {"id":"c","block":"text","text":"Moss"}]}]],
				 "asks":[{"id":"k1","do":"click","blocks":["a","b","c"],"pick":"many"}]}"""));

		advance(game);
		assertThat(view(game, cy).solution())
				.isEqualTo(Games.json("{\"k1\":[\"a\"]}"));
		assertThat(view(game, cy).answer()).isNull();
	}

	@Test
	void theHostSeesHowManyHaveAnsweredAndAfterwardsWhatTheyPicked() {
		Game game = open(1);
		List<Seat> seats = join(game, 4);
		advance(game);
		answer(game, seats.get(0), 1, "{\"k1\":[\"a\",\"b\"]}");
		answer(game, seats.get(1), 1, WRONG);
		int sent = publisher.to(game.host).size();

		// Many answers come at once, so the host is told by the ticker and not for each of them.
		assertThat(publisher.to(seats.get(1).player()).getLast().answer()).isEqualTo(Games.json(WRONG));
		assertThat(publisher.to(game.host)).hasSize(sent);
		games.tick();
		games.tick();
		assertThat(publisher.to(game.host)).hasSize(sent + 1);
		assertThat(publisher.to(game.host).getLast().answers()).isEqualTo(new GameState.Answers(2, 4, null, null, null));

		answer(game, seats.get(2), 1, RIGHT);
		games.removePlayer(game.pin, game.host.token, seats.get(1).player().id);
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		advance(game);
		GameState.Answers answers = publisher.to(game.host).getLast().answers();
		assertThat(answers).isEqualTo(new GameState.Answers(2, 3, Map.of("k1", Map.of("a", 2, "b", 1, "c", 0)), null, null));
		assertThat(((Map<?, ?>) answers.counts().get("k1")).keySet().stream().map(String::valueOf))
				.containsExactly("a", "b", "c");
	}

	// Closing without the last answer being the last event

	@Test
	void aQuestionClosesWhenTheOnlyOneLeftToAnswerIsRemoved() {
		Game game = open(1);
		List<Seat> seats = join(game, 2);
		advance(game);
		answer(game, seats.get(0), 1, RIGHT);

		games.removePlayer(game.pin, game.host.token, seats.get(1).player().id);

		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
		assertThat(seats.get(0).player().points).isEqualTo(1000);
		assertThat(publisher.to(seats.get(0).player()).getLast().playerCount()).isEqualTo(1);
	}

	@Test
	void aLostConnectionIsWaitedForTenSeconds() {
		Game game = open(1);
		List<Seat> seats = join(game, 2);
		advance(game);
		answer(game, seats.get(0), 1, RIGHT);
		games.disconnected(seats.get(1).token());

		clock.advance(GameService.PLAYER_GRACE.minusMillis(1));
		games.tick();
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
		clock.advance(Duration.ofMillis(1));
		games.tick();
		assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
	}

	@Test
	void aPlayerWhoAnsweredAndLeftIsStillExpectedAndNobodyIsNeverEnough() {
		Game game = open(1);
		List<Seat> seats = join(game, 2);
		advance(game);
		answer(game, seats.get(0), 1, RIGHT);
		games.disconnected(seats.get(0).token());
		clock.advance(GameService.PLAYER_GRACE);
		games.tick();
		assertThat(view(game, game.host).answers()).isEqualTo(new GameState.Answers(1, 2, null, null, null));

		games.removePlayer(game.pin, game.host.token, seats.get(0).player().id);
		games.disconnected(seats.get(1).token());
		clock.advance(GameService.PLAYER_GRACE.minusMillis(1));
		games.tick();
		assertThat(view(game, game.host).answers().received()).isZero();
		assertThat(game.phase).isEqualTo(QUESTION_OPEN);
	}

	// Points

	@Test
	void theLeaderboardAddsUpPointsSharesRanksAndShowsTheLatestGain() {
		Game game = open(3);
		List<Seat> seats = join(game, 12);
		advance(game);
		for (int i = 0; i < 12; i++) {
			answer(game, seats.get(i), 1, i == 2 ? WRONG : RIGHT);
		}
		assertThat(view(game, seats.get(0)).result()).isEqualTo(new GameState.Result(1, 1000, 1000));
		assertThat(view(game, seats.get(0)).leaderboard()).isNull();
		advance(game);
		advance(game);
		answer(game, seats.get(3), 2, RIGHT);
		advance(game);
		advance(game);

		GameState state = view(game, seats.get(2));
		assertThat(state.leaderboard()).hasSize(12)
				.startsWith(new GameState.Standing(1, "p3", 2000, 1000), new GameState.Standing(2, "p0", 1000, 0),
						new GameState.Standing(2, "p1", 1000, 0));
		assertThat(state.me()).isEqualTo(new GameState.Me("p2", 0, 12));

		advance(game);
		assertThat(view(game, seats.get(0)).result()).isNull();
		answer(game, seats.get(0), 3, RIGHT);
		advance(game);
		advance(game);
		assertThat(game.phase).isEqualTo(FINISHED);
		assertThat(view(game, game.host).leaderboard()).startsWith(new GameState.Standing(1, "p0", 2000, 1000),
				new GameState.Standing(1, "p3", 2000, 0), new GameState.Standing(3, "p1", 1000, 0));
	}

	@Test
	void joinsAndRemovalsReachEveryone() {
		Game game = open(1);
		Seat bo = join(game, "Bo");
		Seat cy = join(game, "Cy");

		assertThat(publisher.to(bo.player()).getLast().playerCount()).isEqualTo(2);
		assertThat(publisher.to(game.host).getLast().playerCount()).isEqualTo(2);
		games.removePlayer(game.pin, game.host.token, cy.player().id);
		assertThat(publisher.to(bo.player()).getLast().playerCount()).isEqualTo(1);
		assertThat(publisher.to(game.host).getLast().playerCount()).isEqualTo(1);
		assertThat(publisher.to(bo.player())).extracting(GameState::revision).isSorted().doesNotHaveDuplicates();
	}

	// At the same instant

	@Test
	void answersGivenAtTheSameInstantAreEachCountedOnce() throws Exception {
		for (int round = 0; round < 20; round++) {
			Game game = open(1);
			List<Seat> seats = join(game, GameService.MAX_PLAYERS);
			advance(game);

			// Everyone sends twice, as a client that retries too early would.
			var results = atOnce(IntStream.range(0, 2 * seats.size())
					.<Callable<String>>mapToObj(i -> () -> attempt(
							() -> answer(game, seats.get(i / 2), 1, i / 2 % 2 == 0 ? RIGHT : WRONG)))
					.toList());

			assertThat(results).containsOnly("ok");
			assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
			assertThat(view(game, game.host).answers()).isEqualTo(new GameState.Answers(GameService.MAX_PLAYERS,
					GameService.MAX_PLAYERS, Map.of("k1", Map.of("a", 100, "b", 100, "c", 0)), null, null));
			assertThat(seats).extracting(seat -> seat.player().points)
					.containsExactlyElementsOf(IntStream.range(0, seats.size())
							.mapToObj(i -> i % 2 == 0 ? 1000 : 0)
							.toList());
		}
	}

	@Test
	void theTimeoutTheHostTheLastAnswerARemovalAndALostConnectionGiveOneResult() throws Exception {
		var outcomes = new java.util.HashSet<String>();
		for (int round = 0; round < 600; round++) {
			Game game = open(1);
			Seat first = join(game, "first");
			Seat last = join(game, "last");
			Seat removed = join(game, "removed");
			Seat lost = join(game, "lost");
			advance(game);
			answer(game, first, 1, RIGHT);
			games.disconnected(lost.token());
			// The lost connection has used up its grace, and the question has a millisecond left.
			clock.advance(DEADLINE.minusMillis(1));

			List<Callable<String>> events = new ArrayList<>(List.of(() -> attempt(() -> answer(game, last, 1, RIGHT)),
					() -> attempt(() -> games.advance(game.pin, game.host.token, QUESTION_OPEN, 1)),
					() -> attempt(() -> games.removePlayer(game.pin, game.host.token, removed.player().id)),
					() -> attempt(games::tick), () -> attempt(() -> clock.advance(Duration.ofMillis(1)))));
			java.util.Collections.rotate(events, round);
			var results = atOnce(events);
			games.tick();

			String answered = results.get(Math.floorMod(round, 5));
			String advanced = results.get(Math.floorMod(round + 1, 5));
			assertThat(answered).isIn("ok", "question_closed");
			assertThat(advanced).isIn("ok", "game_moved_on");
			outcomes.add(answered + " " + advanced);
			assertThat(game.phase).isEqualTo(QUESTION_CLOSED);
			int expected = answered.equals("ok") ? last.player().points : 0;
			assertThat(last.player().points).isEqualTo(expected);
			assertThat(last.player().answers.containsKey(1)).isEqualTo(answered.equals("ok"));
			// Judged once: points added a second time would be twice as many.
			assertThat(first.player().points).isEqualTo(1000);
			// Whatever each was told after the closing agrees with how it ended.
			for (Seat seat : List.of(first, last)) {
				assertThat(publisher.to(seat.player()))
						.filteredOn(state -> state.state() == QUESTION_CLOSED)
						.isNotEmpty()
						.allSatisfy(state -> {
							assertThat(state.me().points()).isEqualTo(seat.player().points);
							assertThat(state.result().points()).isEqualTo(seat.player().points);
						});
				assertThat(publisher.to(seat.player())).extracting(GameState::revision).isSorted();
				assertThat(publisher.to(seat.player()))
						.extracting(GameState::state)
						.isSortedAccordingTo(java.util.Comparator.naturalOrder());
			}
			publisher.states.clear();
		}
		assertThat(outcomes).as("the answer won some races and lost others")
				.anyMatch(outcome -> outcome.startsWith("ok "))
				.anyMatch(outcome -> outcome.startsWith("question_closed "));
	}

	private static String attempt(Runnable action) {
		try {
			action.run();
			return "ok";
		}
		catch (ApiException refused) {
			return refused.code().code();
		}
	}

	private static <T> List<T> atOnce(List<Callable<T>> calls) throws InterruptedException, ExecutionException {
		var start = new CountDownLatch(1);
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			List<Future<T>> futures = calls.stream().map(call -> threads.submit(() -> {
				start.await();
				return call.call();
			})).toList();
			start.countDown();
			var results = new ArrayList<T>();
			for (Future<T> future : futures) {
				results.add(future.get());
			}
			return results;
		}
	}
}
