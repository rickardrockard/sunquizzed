package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayList;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.quiz.QuizCopy;

/** What games hold together, and who has a place in one (ADR 0020). */
class GameLimitsTest {

	private static final QuizCopy QUIZ = Games.quiz(1);

	private final MutableClock clock = new MutableClock();
	private final InMemoryGameStore store = new InMemoryGameStore();
	private final QuestionTypes types = TestQuestionTypes.create();
	private final long size = GameSizes.of(QUIZ, types, GameService.MAX_PLAYERS);
	private final AtomicInteger pins = new AtomicInteger(100_000);

	private GameService games(GameSizes.Bounds bounds) {
		return new GameService(store, new Recorder(), new PinThrottle(clock), clock, types, finished -> { },
				() -> Integer.toString(pins.getAndIncrement()), bounds);
	}

	private final GameService games = games(GameSizes.Bounds.DEFAULT);

	private static void assertRefused(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOfSatisfying(ApiException.class,
				refused -> assertThat(refused.code()).isEqualTo(code));
	}

	private Player join(Game game, String address) {
		return games.join(game.pin, UUID.randomUUID(), "p" + UUID.randomUUID().toString().substring(0, 8), address,
				null);
	}

	@Test
	void theGamesOfOneAccountAndOfAllHoldOnlySoMuch() {
		var bounded = games(new GameSizes.Bounds(2 * size, 3 * size));
		UUID anna = UUID.randomUUID();
		bounded.create(QUIZ, anna);
		bounded.create(QUIZ, anna);
		assertRefused(() -> bounded.create(QUIZ, anna), ErrorCode.TOO_MANY_GAMES);
		bounded.create(QUIZ, UUID.randomUUID());
		assertRefused(() -> bounded.create(QUIZ, UUID.randomUUID()), ErrorCode.SERVER_FULL);
	}

	@Test
	void aQuizThatWouldNotFitOnItsOwnIsTooLarge() {
		var bounded = games(new GameSizes.Bounds(size - 1, 10 * size));
		assertRefused(() -> bounded.create(QUIZ, UUID.randomUUID()), ErrorCode.QUIZ_TOO_LARGE);
	}

	@Test
	void finishedGamesMakeRoom() {
		var bounded = games(new GameSizes.Bounds(2 * size, 2 * size));
		UUID anna = UUID.randomUUID();
		Game old = bounded.create(QUIZ, anna);
		bounded.finish(old.pin, old.host.token);
		bounded.create(QUIZ, anna);

		bounded.create(QUIZ, anna);
		assertThat(old.ended).isTrue();
		assertThat(store.all()).hasSize(2);
	}

	@Test
	void gamesOpenedAtTheSameInstantCannotPassTheBoundTogether() {
		var bounded = games(new GameSizes.Bounds(5 * size, 100 * size));
		UUID anna = UUID.randomUUID();
		IntStream.range(0, 40).parallel().forEach(i -> {
			try {
				bounded.create(QUIZ, anna);
			}
			catch (ApiException refused) {
				assertThat(refused.code()).isEqualTo(ErrorCode.TOO_MANY_GAMES);
			}
		});
		assertThat(store.all()).hasSize(5);
	}

	@Test
	void aPlayerWhoDoesNotConnectGivesThePlaceBackAndCanJoinAgain() {
		Game game = games.create(QUIZ);
		UUID joinId = UUID.randomUUID();
		String token = games.join(game.pin, joinId, "Anna", "a");
		Player connected = join(game, "a");
		games.connect("s", connected.token);

		clock.advance(GameService.TIME_TO_CONNECT.minusMillis(1));
		games.tick();
		assertThat(game.players).hasSize(2);

		clock.advance(Duration.ofMillis(1));
		games.tick();
		assertThat(game.players.values()).containsExactly(connected);
		assertThat(game.everyone).containsExactly(connected);
		assertRefused(() -> games.connect("late", token), ErrorCode.GAME_NOT_FOUND);
		// The nickname and the join are free.
		assertThat(games.join(game.pin, joinId, "Anna", "a")).isNotEqualTo(token);
		assertThat(game.players).hasSize(2);
	}

	@Test
	void removedPlayersWhoNeverConnectedDoNotCountAndOnlySoManyAreRemembered() {
		Game game = games.create(QUIZ);
		var tokens = new ArrayList<String>();
		for (int i = 0; i < GameService.MAX_JOINS + 10; i++) {
			Player player = join(game, "address " + i);
			tokens.add(player.token);
			games.removePlayer(game.pin, game.host.token, player.id);
		}
		join(game, "another");

		assertThat(game.everyone).hasSize(GameService.MAX_PLAYERS + 1);
		assertRefused(() -> games.connect("first", tokens.getFirst()), ErrorCode.GAME_NOT_FOUND);
		assertRefused(() -> games.connect("latest", tokens.getLast()), ErrorCode.PLAYER_REMOVED);
	}

	@Test
	void anAddressMakesOnlySoManyPlayersAMinuteWhichASchoolPasses() {
		Game first = games.create(QUIZ);
		Game second = games.create(QUIZ);
		for (int i = 0; i < 200; i++) {
			join(first, "school");
		}
		IntStream.range(0, 100).parallel().forEach(i -> {
			try {
				join(second, "school");
			}
			catch (ApiException refused) {
				assertThat(refused.code()).isEqualTo(ErrorCode.TOO_MANY_JOINS);
			}
		});
		assertThat(second.players).hasSize(JoinThrottle.LIMIT - 200);
		join(second, "elsewhere");

		clock.advance(JoinThrottle.WINDOW);
		join(second, "school");
	}
}
