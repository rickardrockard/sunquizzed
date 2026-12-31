package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.game.GameService.Ruling;
import sunquizzed.questiontype.QuestionType;
import sunquizzed.questiontype.QuestionValues;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.result.FinishedGame;

/** Typed answers, and the host's rulings on them (ADR 0015). */
class FreeTextGameTest {

	private static final QuestionType FREE_TEXT = new QuestionType(UUID.randomUUID(), "Free text",
			List.of(Games.json("{\"block\":\"text\"}")), Games.json("{\"block\":\"free-text\"}"),
			Games.json("{\"block\":\"text-match\"}"));

	private final MutableClock clock = new MutableClock();
	private final InMemoryGameStore store = new InMemoryGameStore();
	private final Recorder publisher = new Recorder();
	private final List<FinishedGame> saved = new ArrayList<>();
	private final GameService games = new GameService(store, publisher, new PinThrottle(clock), clock,
			TestQuestionTypes.create(), saved::add);

	private Game game;
	private List<Player> players;

	/** Questions of 20 seconds and 1000 points, where "Oslo" is listed. */
	private static QuizCopy quiz(Timing... timings) {
		return new QuizCopy(UUID.randomUUID(), 1, "Huvudstäder", QuizCopy.Playback.HOST,
				Stream.of(timings)
						.map(timing -> new QuizCopy.Question(FREE_TEXT, timing, 20, 0, 1000,
								new QuestionValues(List.of(Games.json("{\"text\":\"Capital?\"}")), Games.json("{}"),
										Games.json("{\"accepted\":[\"Oslo\"]}"))))
						.toList());
	}

	/** A game with its first question open. */
	private void open(int playerCount, Timing... timings) {
		game = games.create(quiz(timings));
		players = IntStream.range(0, playerCount)
				.mapToObj(i -> (Player) store
						.findByToken(games.join(game.pin, UUID.randomUUID(), "p" + i, "10.0.0." + i))
						.orElseThrow())
				.toList();
		players.forEach(player -> games.connect("session " + player.id, player.token));
		games.connect("host", game.host.token);
		advance();
	}

	private void advance() {
		games.advance(game.pin, game.host.token, game.phase, game.questionNumber);
	}

	private void answer(int player, String text) {
		games.answer(game.pin, players.get(player).token, game.questionNumber,
				Games.JSON.valueToTree(java.util.Map.of("text", text)));
	}

	private void rule(String key, boolean correct) {
		games.rule(game.pin, game.host.token, game.questionNumber, List.of(new Ruling(key, correct)));
	}

	private GameState host() {
		return new GameViews(game, TestQuestionTypes.create(), clock.instant()).of(game.host);
	}

	private GameState view(int player) {
		return new GameViews(game, TestQuestionTypes.create(), clock.instant()).of(players.get(player));
	}

	private List<Integer> points() {
		return players.stream().map(player -> player.points).toList();
	}

	private static void assertRefused(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOfSatisfying(ApiException.class,
				refused -> assertThat(refused.code()).isEqualTo(code));
	}

	@Test
	void aListedAnswerIsAcceptedAtOnceAndOthersWait() {
		open(4, Timing.LIMIT, Timing.LIMIT);
		answer(0, " OSLO ");
		answer(1, "Ny  York");
		answer(2, "ny york\u00A0");

		assertThat(host().answers().groups()).containsExactly(new GameState.Group("oslo", "OSLO", 1, true),
				new GameState.Group("ny york", "Ny York", 2, null));
		assertThat(host().solution()).isNull();
		assertThat(view(1).answer()).isEqualTo(Games.json("{\"text\":\"Ny York\"}"));

		answer(3, "Bergen");
		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
		assertThat(view(0).result()).isEqualTo(new GameState.Result(1, 1000, 1000));
		assertThat(view(1).result()).isNull();
		assertThat(view(1).me().points()).isZero();
		assertThat(view(1).solution().path("accepted")).isEqualTo(Games.json("[\"Oslo\"]"));
		assertRefused(this::advance, ErrorCode.ANSWERS_WAITING);

		rule("ny york", true);
		assertRefused(this::advance, ErrorCode.ANSWERS_WAITING);
		rule("bergen", false);
		assertThat(points()).containsExactly(1000, 1000, 1000, 0);
		advance();
		assertThat(game.phase).isEqualTo(GameState.Phase.LEADERBOARD);
	}

	@Test
	void rulingsGiveThePointsOfTheArrivalWithEveryTimingBeforeAndAfterTheClosing() {
		for (Timing timing : Timing.values()) {
			for (boolean early : new boolean[] { true, false }) {
				open(2, timing);
				clock.advance(Duration.ofSeconds(10));
				answer(0, "Bergen");
				if (early) {
					rule("bergen", true);
					assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_OPEN);
				}
				clock.advance(Duration.ofSeconds(5));
				advance();
				if (!early) {
					assertThat(players.get(0).points).isZero();
					rule("bergen", true);
				}
				int expected = timing == Timing.SPEED ? 750 : 1000;
				assertThat(players.get(0).points).as("%s, early %s", timing, early).isEqualTo(expected);
				assertThat(view(0).result()).isEqualTo(new GameState.Result(1, expected, 1000));
				assertThat(view(1).result()).isEqualTo(new GameState.Result(0, 0, 1000));
			}
		}
	}

	@Test
	void theLastRulingCountsAlsoAgainstTheListAndPointsAreNeverAddedTwice() {
		open(3, Timing.LIMIT, Timing.LIMIT);
		answer(0, "oslo");
		answer(1, "Christiania");
		advance();

		rule("christiania", true);
		rule("christiania", true);
		assertThat(points()).containsExactly(1000, 1000, 0);
		assertThat(view(2).solution().path("accepted")).isEqualTo(Games.json("[\"Oslo\",\"Christiania\"]"));
		rule("oslo", false);
		assertThat(points()).containsExactly(0, 1000, 0);
		assertThat(view(2).solution().path("accepted")).isEqualTo(Games.json("[\"Christiania\"]"));

		advance();
		rule("oslo", true);
		rule("christiania", false);
		rule("christiania", true);
		rule("christiania", false);
		assertThat(points()).containsExactly(1000, 0, 0);
		var leaderboard = publisher.to(players.get(2)).getLast();
		assertThat(leaderboard.state()).isEqualTo(GameState.Phase.LEADERBOARD);
		assertThat(leaderboard.leaderboard()).extracting(GameState.Standing::nickname, GameState.Standing::points,
				GameState.Standing::gained).startsWith(tuple("p0", 1000, 1000));
		assertThat(leaderboard.solution().path("accepted")).isEqualTo(Games.json("[\"Oslo\"]"));

		// The next question starts afresh.
		advance();
		answer(0, "Christiania");
		advance();
		assertThat(host().answers().groups()).containsExactly(new GameState.Group("christiania", "Christiania", 1, null));
		rule("christiania", true);
		assertThat(points()).containsExactly(2000, 0, 0);
	}

	@Test
	void aRulingHoldsForAnEqualAnswerThatComesLater() {
		open(3, Timing.SPEED);
		answer(0, "Ström");
		rule("ström", true);
		clock.advance(Duration.ofSeconds(20));
		answer(1, "STRÖM");
		// Accents count.
		answer(2, "Strom");

		assertThat(host().answers().groups()).containsExactly(new GameState.Group("ström", "Ström", 2, true),
				new GameState.Group("strom", "Strom", 1, null));
		assertThat(points()).containsExactly(1000, 500, 0);
	}

	@Test
	void whileTheQuestionIsOpenOnlyTheHostIsToldOfARuling() {
		open(2, Timing.LIMIT);
		answer(0, "Bergen");
		int toPlayers = publisher.to(players.get(0)).size() + publisher.to(players.get(1)).size();
		int toHost = publisher.to(game.host).size();

		rule("bergen", true);

		assertThat(publisher.to(players.get(0)).size() + publisher.to(players.get(1)).size()).isEqualTo(toPlayers);
		assertThat(publisher.to(game.host)).hasSize(toHost + 1);
		assertThat(publisher.to(game.host).getLast().answers().groups())
				.containsExactly(new GameState.Group("bergen", "Bergen", 1, true));
		assertThat(publisher.to(players.get(0))).allSatisfy(state -> {
			assertThat(state.result()).isNull();
			assertThat(state.solution()).isNull();
			assertThat(state.answers()).isNull();
		});

		// A key that no answer has, such as a listed one, changes nothing and is not kept.
		rule("oslo", false);
		assertThat(publisher.to(game.host)).hasSize(toHost + 1);
		assertThat(game.rulings).containsOnlyKeys("bergen");
	}

	@Test
	void rulingsAreOnlyTakenFromTheOpeningThroughTheLeaderboardAndOnlyFromTheHost() {
		game = games.create(quiz(Timing.LIMIT, Timing.LIMIT));
		String token = games.join(game.pin, UUID.randomUUID(), "Bo", "a");
		var rulings = List.of(new Ruling("x", true));
		assertRefused(() -> games.rule(game.pin, game.host.token, 0, rulings), ErrorCode.GAME_MOVED_ON);

		advance();
		assertRefused(() -> games.rule(game.pin, token, 1, rulings), ErrorCode.NOT_ALLOWED);
		assertRefused(() -> games.rule(game.pin, "no such token", 1, rulings), ErrorCode.GAME_NOT_FOUND);
		assertRefused(() -> games.rule(game.pin, game.host.token, 2, rulings), ErrorCode.GAME_MOVED_ON);
		games.answer(game.pin, token, 1, Games.json("{\"text\":\"Bergen\"}"));
		games.rule(game.pin, game.host.token, 1, List.of(new Ruling("bergen", false)));
		advance();
		games.rule(game.pin, game.host.token, 1, List.of(new Ruling("bergen", true)));
		advance();
		assertRefused(() -> games.rule(game.pin, game.host.token, 1, rulings), ErrorCode.GAME_MOVED_ON);
		advance();
		advance();
		assertThat(game.phase).isEqualTo(GameState.Phase.FINISHED);
		assertRefused(() -> games.rule(game.pin, game.host.token, 2, rulings), ErrorCode.GAME_MOVED_ON);
	}

	@Test
	void aRulingAfterTheTimeIsUpFindsTheQuestionClosed() {
		open(2, Timing.LIMIT);
		answer(0, "Bergen");
		clock.advance(Duration.ofSeconds(21));

		rule("bergen", true);

		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
		assertThat(points()).containsExactly(1000, 0);
	}

	@Test
	void aRemovedPlayerNeitherWaitsNorIsCounted() {
		open(3, Timing.LIMIT, Timing.LIMIT);
		answer(0, "Bergen");
		answer(1, "bergen");
		answer(2, "Moss");
		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);

		games.removePlayer(game.pin, game.host.token, players.get(0).id);
		// The text stays the first that arrived.
		assertThat(host().answers().groups()).containsExactly(new GameState.Group("bergen", "Bergen", 1, null),
				new GameState.Group("moss", "Moss", 1, null));
		rule("bergen", true);
		assertRefused(this::advance, ErrorCode.ANSWERS_WAITING);
		games.removePlayer(game.pin, game.host.token, players.get(2).id);
		assertThat(host().answers().groups()).containsExactly(new GameState.Group("bergen", "Bergen", 1, true));
		assertThat(players.get(1).points).isEqualTo(1000);
		advance();
		assertThat(game.phase).isEqualTo(GameState.Phase.LEADERBOARD);
	}

	@Test
	void anAnswerIsFinalAndARetryInAnotherCaseIsAccepted() {
		open(3, Timing.LIMIT, Timing.LIMIT);
		answer(0, "Ny York");
		answer(0, "  NY   york ");
		assertRefused(() -> answer(0, "Newyork"), ErrorCode.ALREADY_ANSWERED);
		advance();
		answer(0, "ny york");
		assertRefused(() -> answer(1, "ny york"), ErrorCode.QUESTION_CLOSED);
		assertThat(players.get(0).answers.get(1).value()).isEqualTo(Games.json("{\"text\":\"Ny York\"}"));
	}

	@Test
	void anAnswerIsFrom1To100VisibleCharacters() {
		open(2, Timing.LIMIT);
		for (String text : List.of("", "   ", "\u200B", "a".repeat(101), "a\u0000", "\uD800")) {
			assertThatThrownBy(() -> answer(0, text)).isInstanceOf(sunquizzed.error.ValidationFailedException.class);
		}
		assertThat(players.get(0).answers).isEmpty();
		assertThat(game.distinctAnswers).isEmpty();
		answer(0, "  " + "a".repeat(100) + "  ");
		assertThat(players.get(0).answers).hasSize(1);
	}

	@Test
	void finishingWhileAnswersWaitSavesThemWithoutAShare() {
		game = games.create(quiz(Timing.LIMIT), UUID.randomUUID());
		String bo = games.join(game.pin, UUID.randomUUID(), "Bo", "a");
		String cy = games.join(game.pin, UUID.randomUUID(), "Cy", "a");
		advance();
		games.answer(game.pin, bo, 1, Games.json("{\"text\":\"Bergen\"}"));
		games.answer(game.pin, cy, 1, Games.json("{\"text\":\"oslo\"}"));
		games.rule(game.pin, game.host.token, 1, List.of(new Ruling("oslo", false)));

		games.finish(game.pin, game.host.token);

		assertThat(saved).singleElement().satisfies(result -> {
			assertThat(result.players().get(0).answers())
					.containsExactly(new FinishedGame.Answered(1, Games.json("{\"text\":\"Bergen\"}"), null, null, null, null, 1000));
			assertThat(result.players().get(1).answers())
					.containsExactly(new FinishedGame.Answered(1, Games.json("{\"text\":\"oslo\"}"), 0.0, 0, null, null, 1000));
			// The quiz's list, not the rulings of this game.
			assertThat(result.questions().get(0).scoring().path("accepted")).isEqualTo(Games.json("[\"Oslo\"]"));
		});
	}

	@Test
	void manyAnswersAndRulingsAtTheSameInstantGiveEveryPointOnce() throws Exception {
		List<String> texts = List.of("Oslo", "Bergen", "Moss", "Voss", "Lom");
		for (int round = 0; round < 10; round++) {
			open(GameService.MAX_PLAYERS, Timing.LIMIT);
			var start = new CountDownLatch(1);
			try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
				var tasks = new ArrayList<Future<?>>();
				for (int i = 0; i < GameService.MAX_PLAYERS; i++) {
					int player = i;
					tasks.add(executor.submit(() -> {
						start.await();
						// The last one stays silent, so that the question stays open until the host closes it.
						if (player < GameService.MAX_PLAYERS - 1) {
							answer(player, texts.get(player % 5));
						}
						return null;
					}));
				}
				for (int i = 0; i < 200; i++) {
					int press = i;
					tasks.add(executor.submit(() -> {
						start.await();
						games.rule(game.pin, game.host.token, 1,
								List.of(new Ruling(texts.get(press % 5).toLowerCase(), press % 3 == 0)));
						return null;
					}));
				}
				tasks.add(executor.submit(() -> {
					start.await();
					games.advance(game.pin, game.host.token, GameState.Phase.QUESTION_OPEN, 1);
					return null;
				}));
				start.countDown();
				for (int i = 0; i < tasks.size(); i++) {
					try {
						tasks.get(i).get();
					}
					catch (java.util.concurrent.ExecutionException failure) {
						// Only an answer that came after the host closed the question.
						assertThat(i).isLessThan(GameService.MAX_PLAYERS);
						assertThat(((ApiException) failure.getCause()).code()).isEqualTo(ErrorCode.QUESTION_CLOSED);
					}
				}
			}
			// What the last rulings say is what counts, whatever came before.
			games.rule(game.pin, game.host.token, 1,
					texts.stream().map(text -> new Ruling(text.toLowerCase(), text.length() == 4)).toList());

			assertThat(players).allSatisfy(player -> {
				var sent = player.answers.get(1);
				int expected = sent != null && sent.value().path("text").asString().length() == 4 ? 1000 : 0;
				assertThat(player.points).isEqualTo(expected);
				assertThat(player.result.points()).isEqualTo(expected);
			});
		}
	}
}
