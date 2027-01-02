package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.game.GameState.Phase;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.result.FinishedGame;

/** The state {@code PAGE} of a live game, see "Live" in {@code docs/contracts/pages.md}. */
class PageGameTest {

	private final MutableClock clock = new MutableClock();
	private final QuestionTypes types = TestQuestionTypes.create();
	private final InMemoryGameStore store = new InMemoryGameStore();
	private final List<FinishedGame> saved = new ArrayList<>();
	private final GameService games = new GameService(store, new Recorder(), new PinThrottle(clock), clock, types,
			saved::add);
	private final UUID host = UUID.randomUUID();

	private Player join(Game game, String nickname) {
		return games.join(game.pin, UUID.randomUUID(), nickname, "a", null);
	}

	private void advance(Game game) {
		games.advance(game.pin, game.host.token, game.phase, game.questionNumber, 1,
				game.phase == Phase.PAGE ? game.page : null);
	}

	private void answer(Game game, Player player, int number, String option) {
		games.answer(game.pin, player.token, number, Games.json("{\"k1\":[\"" + option + "\"]}"));
	}

	private GameState view(Participant participant) {
		Game game = participant.game;
		game.lock.lock();
		try {
			return new GameViews(game, types, clock.instant()).of(participant);
		}
		finally {
			game.lock.unlock();
		}
	}

	private static void assertCode(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOf(ApiException.class)
				.extracting(failure -> ((ApiException) failure).code())
				.isEqualTo(code);
	}

	/** State, question number and, on a page, its number and how many stand there. */
	private String at(Game game) {
		GameState state = view(game.host);
		var at = state.state() + " " + state.questionNumber();
		if (state.page() != null) {
			at += " " + state.page().number() + "/" + state.page().count();
		}
		return Boolean.TRUE.equals(state.nextPage()) ? at + " next" : at;
	}

	@Test
	void pagesStandBeforeTheirQuestionAfterTheLeaderboardAndBeforeTheEnd() {
		Game game = games.create(Games.paged(3, 0, 0, 1, 3, 3), host);
		Player anna = join(game, "Anna");
		var steps = new ArrayList<>(List.of(at(game)));
		while (game.phase != Phase.FINISHED) {
			advance(game);
			steps.add(at(game));
			assertThat(view(anna).nextPage()).isEqualTo(view(game.host).nextPage());
		}

		assertThat(steps).containsExactly("LOBBY 0 next", "PAGE 0 1/2 next", "PAGE 0 2/2", "QUESTION_OPEN 1",
				"QUESTION_CLOSED 1", "LEADERBOARD 1 next", "PAGE 1 1/1", "QUESTION_OPEN 2", "QUESTION_CLOSED 2",
				"LEADERBOARD 2", "QUESTION_OPEN 3", "QUESTION_CLOSED 3 next", "PAGE 3 1/2 next", "PAGE 3 2/2",
				"FINISHED 3");
		assertThat(saved).singleElement().extracting(FinishedGame::questionsClosed).isEqualTo(3);
	}

	@Test
	void aPageShowsTheDesignAndNothingOfAQuestionAndNoClockEndsIt() {
		Game game = games.create(Games.paged(1, 0, 1));
		Player anna = join(game, "Anna");
		for (String text : List.of("Page 1", "Page 2")) {
			while (game.phase != Phase.PAGE) {
				advance(game);
			}
			games.connect("h" + text, game.host.token);
			games.connect("p" + text, anna.token);
			clock.advance(Duration.ofMinutes(10));
			games.tick();

			for (Participant each : List.of(anna, game.host)) {
				GameState state = view(each);
				assertThat(state.state()).isEqualTo(Phase.PAGE);
				assertThat(state.page().design().at("/rows/0/0/blocks/0/text").asString()).isEqualTo(text);
				assertThat(state.page().playback()).isEqualTo(QuizCopy.Playback.HOST);
				assertThat(state).extracting(GameState::question, GameState::solution, GameState::playing,
						GameState::answer, GameState::draft, GameState::fromDraft, GameState::result,
						GameState::answers, GameState::leaderboard).containsOnlyNulls();
				assertThat(state.playerCount()).isOne();
				assertThat(state.questionCount()).isOne();
			}
			assertThat(view(anna).me()).isNotNull();
			assertThat(view(game.host).players()).hasSize(1);
			advance(game);
		}
	}

	@Test
	void leavingAPageTakesItsNumberSoThatAPressThatArrivesTwiceTakesOneStep() {
		Game game = games.create(Games.paged(2, 1, 1));
		join(game, "Anna");
		for (int i = 0; i < 4; i++) {
			advance(game);
		}
		assertThat(at(game)).isEqualTo("PAGE 1 1/2 next");

		assertThatThrownBy(() -> games.advance(game.pin, game.host.token, Phase.PAGE, 1))
				.isInstanceOfSatisfying(ValidationFailedException.class,
						failure -> assertThat(failure.errors()).extracting(error -> error.pointer() + " " + error.code())
								.containsExactly("/page required"));
		// A step is not a page.
		assertThatThrownBy(() -> games.advance(game.pin, game.host.token, Phase.PAGE, 1, 1))
				.isInstanceOf(ValidationFailedException.class);
		assertCode(() -> games.advance(game.pin, game.host.token, Phase.PAGE, 1, null, 2), ErrorCode.GAME_MOVED_ON);
		assertCode(() -> games.advance(game.pin, game.host.token, Phase.PAGE, 0, null, 1), ErrorCode.GAME_MOVED_ON);
		assertCode(() -> games.advance(game.pin, game.host.token, Phase.LEADERBOARD, 1), ErrorCode.GAME_MOVED_ON);
		games.advance(game.pin, game.host.token, Phase.PAGE, 1, null, 1);
		assertCode(() -> games.advance(game.pin, game.host.token, Phase.PAGE, 1, null, 1), ErrorCode.GAME_MOVED_ON);
		assertThat(at(game)).isEqualTo("PAGE 1 2/2");
		games.advance(game.pin, game.host.token, Phase.PAGE, 1, null, 2);
		assertCode(() -> games.advance(game.pin, game.host.token, Phase.PAGE, 1, null, 2), ErrorCode.GAME_MOVED_ON);
		assertThat(at(game)).isEqualTo("QUESTION_OPEN 2");
	}

	@Test
	void onlyTheHostGoesOnAndOnlyOnceHoweverManyPressAtOnce() throws Exception {
		Game game = games.create(Games.paged(1, 0, 0, 0));
		Player anna = join(game, "Anna");
		advance(game);
		assertCode(() -> games.advance(game.pin, anna.token, Phase.PAGE, 0, null, 1), ErrorCode.NOT_ALLOWED);

		var barrier = new CyclicBarrier(50);
		try (var threads = Executors.newFixedThreadPool(50)) {
			var presses = IntStream.range(0, 50).<Callable<Boolean>>mapToObj(i -> () -> {
				barrier.await();
				try {
					games.advance(game.pin, game.host.token, Phase.PAGE, 0, null, 1);
					return true;
				}
				catch (ApiException refused) {
					assertThat(refused.code()).isEqualTo(ErrorCode.GAME_MOVED_ON);
					return false;
				}
			}).toList();
			int taken = 0;
			for (var press : threads.invokeAll(presses)) {
				taken += press.get() ? 1 : 0;
			}
			assertThat(taken).isOne();
		}
		assertThat(at(game)).isEqualTo("PAGE 0 2/3 next");
	}

	@Test
	void startingOnAPageNeedsPlayersAndTheGameCanBeEndedAndPlayersRemovedThere() {
		Game game = games.create(Games.paged(1, 0), host);
		assertCode(() -> advance(game), ErrorCode.NO_PLAYERS);
		Player anna = join(game, "Anna");
		join(game, "Bo");
		advance(game);

		games.removePlayer(game.pin, game.host.token, anna.id);
		assertThat(view(game.host).playerCount()).isOne();
		assertThat(at(game)).isEqualTo("PAGE 0 1/1");
		games.finish(game.pin, game.host.token);

		assertThat(at(game)).isEqualTo("FINISHED 0");
		assertThat(view(game.host).leaderboard()).hasSize(1);
		// No question was closed.
		assertThat(saved).isEmpty();
	}

	@Test
	void answersDraftsAndRulingsAreRefusedOnAPageAndTheSameAnswerIsTakenAgain() {
		Game game = games.create(Games.paged(2, 0, 1));
		Player anna = join(game, "Anna");
		Player bo = join(game, "Bo");
		advance(game);
		assertCode(() -> answer(game, anna, 1, "a"), ErrorCode.QUESTION_CLOSED);
		assertCode(() -> games.draft(game.pin, anna.token, 1, Games.json("{\"k1\":[\"a\"]}")),
				ErrorCode.QUESTION_CLOSED);
		assertCode(() -> games.rule(game.pin, game.host.token, 0, List.of()), ErrorCode.GAME_MOVED_ON);
		advance(game);
		answer(game, anna, 1, "a");
		advance(game);
		advance(game);
		advance(game);
		assertThat(at(game)).isEqualTo("PAGE 1 1/1");

		answer(game, anna, 1, "a");
		assertCode(() -> answer(game, anna, 1, "b"), ErrorCode.QUESTION_CLOSED);
		assertCode(() -> games.draft(game.pin, anna.token, 1, Games.json("{\"k1\":[\"b\"]}")),
				ErrorCode.QUESTION_CLOSED);
		assertCode(() -> answer(game, bo, 1, "a"), ErrorCode.QUESTION_CLOSED);
		assertCode(() -> answer(game, bo, 2, "a"), ErrorCode.QUESTION_CLOSED);
		assertCode(() -> games.draft(game.pin, bo.token, 2, Games.json("{\"k1\":[\"a\"]}")),
				ErrorCode.QUESTION_CLOSED);
		assertCode(() -> games.rule(game.pin, game.host.token, 1,
				List.of(new GameService.Ruling("k1", "a", true))), ErrorCode.GAME_MOVED_ON);
		assertThat(anna.points).isPositive();

		// An earlier question than the latest is refused as ever.
		advance(game);
		answer(game, anna, 2, "a");
		advance(game);
		assertCode(() -> answer(game, anna, 1, "b"), ErrorCode.ALREADY_ANSWERED);
	}

	@Test
	void theFinalLeaderboardAfterALastPageHasWhatTheLastQuestionGave() {
		Game game = games.create(Games.paged(2, 2));
		Player anna = join(game, "Anna");
		advance(game);
		answer(game, anna, 1, "a");
		advance(game);
		advance(game);
		answer(game, anna, 2, "a");
		advance(game);
		assertThat(at(game)).isEqualTo("PAGE 2 1/1");
		// One who joins here was in no question.
		join(game, "Bo");
		advance(game);

		assertThat(view(anna).leaderboard()).extracting(GameState.Standing::nickname, GameState.Standing::points,
				GameState.Standing::gained)
				.containsExactly(org.assertj.core.groups.Tuple.tuple("Anna", 2000, 1000),
						org.assertj.core.groups.Tuple.tuple("Bo", 0, 0));
	}

	@Test
	void whoJoinsOrConnectsAgainOnAPageSeesItAndIsInFromTheNextQuestion() {
		Game game = games.create(Games.paged(2, 0, 1));
		join(game, "Anna");
		advance(game);
		Player early = join(game, "Early");
		games.connect("phone", early.token);
		games.disconnected("phone");
		games.connect("again", early.token);
		games.subscribed("again");
		assertThat(view(early).page().number()).isOne();
		advance(game);
		assertThat(view(early).playing()).isTrue();
		advance(game);
		advance(game);
		advance(game);
		Player late = join(game, "Late");
		assertThat(view(late).state()).isEqualTo(Phase.PAGE);
		assertThat(view(late).playing()).isNull();
		advance(game);

		assertThat(view(late).playing()).isTrue();
		answer(game, late, 2, "a");
	}

	@Test
	void whatTheHistoryGetsIsTheSameAsWithoutPages() {
		for (QuizCopy quiz : List.of(Games.quiz(2), Games.paged(2, 0, 1, 1, 2))) {
			Game game = games.create(quiz, host);
			Player anna = join(game, "Anna");
			Player bo = join(game, "Bo");
			while (game.phase != Phase.FINISHED) {
				if (game.phase == Phase.QUESTION_OPEN) {
					clock.advance(Duration.ofSeconds(5));
					answer(game, anna, game.questionNumber, "a");
					answer(game, bo, game.questionNumber, "b");
				}
				else {
					advance(game);
				}
			}
		}

		FinishedGame without = saved.get(0);
		FinishedGame with = saved.get(1);
		assertThat(with).usingRecursiveComparison()
				.ignoringFields("id", "quizId", "finishedAt")
				.isEqualTo(without);
	}

	@ParameterizedTest
	@EnumSource
	void aPhoneGetsTheFileOfASoundInPartsOnAPageOnlyIfThePhonesPlay(QuizCopy.Playback playback) {
		var quiz = Games.quiz(1);
		var page = new QuizCopy.Page(0, Games.json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"media","file":"song.m4a","kind":"sound",
				  "parts":[{"from":0,"to":10}]}]}]],"asks":[]}"""));
		Game game = games.create(new QuizCopy(quiz.quizId(), 1, quiz.title(), playback, quiz.questions(),
				List.of(page)));
		Player anna = join(game, "Anna");
		advance(game);

		var file = "/rows/0/0/blocks/0/file";
		assertThat(view(game.host).page().design().at(file).asString("")).isEqualTo("song.m4a");
		assertThat(view(anna).page().design().at(file).asString(""))
				.isEqualTo(playback == QuizCopy.Playback.HOST ? "" : "song.m4a");
		assertThat(view(anna).page().design().at("/rows/0/0/blocks/0/parts")).hasSize(1);
	}

	private static QuizCopy withFiles() {
		var quiz = Games.paged(1);
		var page = new QuizCopy.Page(1, Games.json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"p","block":"media","file":"page.jpg","kind":"picture"},
				  {"id":"s","block":"media","file":"song.m4a","kind":"sound","parts":[{"from":0,"to":10}]}]}]],
				 "asks":[]}"""));
		return new QuizCopy(quiz.quizId(), 1, quiz.title(), quiz.playback(), quiz.questions(), List.of(page));
	}

	@Test
	void theFilesOfPagesAreHeldAndCountInTheSizeAlsoInATrial() {
		long without = GameSizes.of(Games.quiz(1), types, 5);
		assertThat(GameSizes.of(withFiles(), types, 5)).isGreaterThan(without);

		var trial = games.createTrial(withFiles(), host, "Anna");
		assertThat(games.heldFiles()).containsExactlyInAnyOrder("page.jpg", "song.m4a");
		assertThat(trial.game().size).isEqualTo(GameSizes.of(withFiles(), types, 1));
		games.finish(trial.game().pin, trial.game().host.token);
		assertThat(games.heldFiles()).isEmpty();

		Game game = games.create(withFiles());
		assertThat(games.heldFiles()).containsExactlyInAnyOrder("page.jpg", "song.m4a");
		assertThat(game.size).isEqualTo(GameSizes.of(withFiles(), types, GameService.MAX_PLAYERS));
	}
}
