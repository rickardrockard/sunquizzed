package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.result.FinishedGame;

/** Accounts in games, and what is handed over to be saved. */
class GameRecordingTest {

	private final MutableClock clock = new MutableClock();
	private final InMemoryGameStore store = new InMemoryGameStore();
	private final List<FinishedGame> saved = new ArrayList<>();
	private final GameService games = new GameService(store, new Recorder(), new PinThrottle(clock), clock,
			TestQuestionTypes.create(), saved::add);
	private final UUID host = UUID.randomUUID();

	private Player join(Game game, String nickname, UUID account) {
		return games.join(game.pin, UUID.randomUUID(), nickname, "a", account);
	}

	private void advance(Game game) {
		games.advance(game.pin, game.host.token, game.phase, game.questionNumber);
	}

	private void answer(Game game, Player player, String option) {
		games.answer(game.pin, player.token, game.questionNumber, Games.json("{\"selected\":[\"" + option + "\"]}"));
	}

	@Test
	void aFinishedGameIsHandedOverOnceWithPlacesAndEveryClosedQuestion() {
		Game game = games.create(Games.quiz(3), host);
		UUID anna = UUID.randomUUID();
		Player first = join(game, "Anna", anna);
		Player second = join(game, "Bo", null);
		Player removed = join(game, "Rude", null);
		advance(game);
		answer(game, first, "a");
		answer(game, second, "b");
		answer(game, removed, "a");
		games.removePlayer(game.pin, game.host.token, removed.id);
		Player late = join(game, "Late", null);
		advance(game);
		advance(game);
		answer(game, first, "a");
		// Open, so it gives no result.
		games.finish(game.pin, game.host.token);
		games.finish(game.pin, game.host.token);
		clock.advance(GameService.HOST_ABSENCE);
		games.tick();

		assertThat(saved).hasSize(1);
		FinishedGame result = saved.getFirst();
		assertThat(result.id()).isEqualTo(game.id);
		assertThat(result.quizId()).isEqualTo(game.quiz.quizId());
		assertThat(result.host()).isEqualTo(host);
		assertThat(result.questionsClosed()).isOne();
		assertThat(result.questions()).hasSize(3);
		assertThat(result.players())
				.extracting(FinishedGame.Player::account, FinishedGame.Player::nickname, FinishedGame.Player::place,
						FinishedGame.Player::points)
				.containsExactly(tuple(anna, "Anna", 1, 1000), tuple(null, "Bo", 2, 0), tuple(null, "Late", 2, 0));
		assertThat(result.players().get(0).answers())
				.containsExactly(new FinishedGame.Answered(1, Games.json("{\"selected\":[\"a\"]}"), 1.0, 1000, null, null, 1000));
		assertThat(result.players().get(2).answers()).isEmpty();
		assertThat(late.accountId).isNull();
	}

	@Test
	void theLastQuestionLeadsToSaving() {
		Game game = games.create(Games.quiz(1), host);
		join(game, "Bo", null);
		advance(game);
		advance(game);
		assertThat(saved).isEmpty();
		advance(game);

		assertThat(saved).singleElement().satisfies(result -> {
			assertThat(result.questionsClosed()).isOne();
			// In the question without an answer, which is not the same as not in it.
			assertThat(result.players().getFirst().answers())
					.containsExactly(new FinishedGame.Answered(1, null, 0.0, 0));
		});
	}

	@Test
	void aGameWithoutAClosedQuestionIsNotSavedAlsoWhenTheHostEndsIt() {
		Game lobby = games.create(Games.quiz(1), host);
		Game open = games.create(Games.quiz(2), host);
		join(lobby, "Bo", null);
		join(open, "Bo", null);
		advance(open);

		games.finish(lobby.pin, lobby.host.token);
		games.finish(open.pin, open.host.token);

		assertThat(saved).isEmpty();
	}

	@Test
	void aGameWithoutAnyAccountIsNotSaved() {
		Game game = games.create(Games.quiz(1));
		join(game, "Bo", null);
		advance(game);
		advance(game);
		games.finish(game.pin, game.host.token);

		assertThat(saved).isEmpty();
	}

	@Test
	void aGameRemovedUnfinishedIsSavedIfAQuestionHasClosed() {
		Game closed = games.create(Games.quiz(2), host);
		Game open = games.create(Games.quiz(2), host);
		Game lobby = games.create(Games.quiz(2), host);
		for (Game game : List.of(closed, open, lobby)) {
			join(game, "Bo", null);
		}
		advance(open);
		advance(closed);
		advance(closed);
		var closedAt = clock.instant();

		clock.advance(GameService.HOST_ABSENCE);
		games.tick();

		// The open question of the other game closed for its time only after the game was due.
		assertThat(saved).extracting(FinishedGame::id).containsExactly(closed.id);
		assertThat(saved.getFirst().finishedAt()).isEqualTo(closedAt);
	}

	@Test
	void anAccountHasOnePlaceInAGameHoweverItJoins() {
		Game game = games.create(Games.quiz(1), host);
		UUID account = UUID.randomUUID();

		Player first = join(game, "Anna", account);

		assertThat(join(game, "Other", account)).isSameAs(first);
		assertThat(join(game, "", account)).isSameAs(first);
		assertThat(game.players).hasSize(1);
		// The host can play in their own game.
		assertThat(join(game, "Me", host)).isNotSameAs(first);
	}

	@Test
	void aGuestJoinBecomesTheAccounts() {
		Game game = games.create(Games.quiz(1), host);
		UUID joinId = UUID.randomUUID();
		UUID account = UUID.randomUUID();
		Player guest = games.join(game.pin, joinId, "Anna", "a", null);

		assertThat(games.join(game.pin, joinId, "Anna", "a", account)).isSameAs(guest);
		assertThat(guest.accountId).isEqualTo(account);
		assertThat(join(game, "New", account)).isSameAs(guest);
	}

	@Test
	void theAccountsPlaceGoesBeforeTheGuestsOfTheSameJoin() {
		Game game = games.create(Games.quiz(1), host);
		UUID account = UUID.randomUUID();
		UUID unheard = UUID.randomUUID();
		UUID connected = UUID.randomUUID();
		Player own = join(game, "Anna", account);
		Player ghost = games.join(game.pin, unheard, "Ghost", "a", null);
		Player real = games.join(game.pin, connected, "Real", "a", null);
		games.connect("session", real.token);

		assertThat(games.join(game.pin, unheard, "Ghost", "a", account)).isSameAs(own);
		assertThat(games.join(game.pin, connected, "Real", "a", account)).isSameAs(own);

		// The guest's place that nobody ever used is gone; one that was used stays a guest's.
		assertThat(game.players.values()).containsExactly(own, real);
		assertThat(real.accountId).isNull();
		assertThat(ghost.removed).isTrue();
		assertThat(games.join(game.pin, unheard, "Ghost", "a", null)).isSameAs(own);
		// Its token still goes with the game.
		assertThat(game.participants()).contains(ghost);
	}

	@Test
	void aRemovedAccountMayJoinAgainAsAGuestCan() {
		Game game = games.create(Games.quiz(1), host);
		UUID joinId = UUID.randomUUID();
		UUID account = UUID.randomUUID();
		Player first = games.join(game.pin, joinId, "Anna", "a", account);
		games.removePlayer(game.pin, game.host.token, first.id);

		assertThat(org.assertj.core.api.Assertions.catchThrowable(
				() -> games.join(game.pin, joinId, "Anna", "a", account))).hasMessageContaining("player_removed");
		assertThat(join(game, "Anna", account)).isNotSameAs(first);
		assertThat(game.players).hasSize(1);
	}

	@Test
	void anotherAccountDoesNotTakeThePlaceOfAJoinId() {
		Game game = games.create(Games.quiz(1), host);
		UUID joinId = UUID.randomUUID();
		Player anna = games.join(game.pin, joinId, "Anna", "a", UUID.randomUUID());

		Player bo = games.join(game.pin, joinId, "Bo", "a", UUID.randomUUID());

		assertThat(bo).isNotSameAs(anna);
		assertThat(game.participants()).contains(anna, bo);
	}

	@Test
	void oneAccountJoiningFromManyDevicesAtTheSameInstantGetsOnePlace() throws Exception {
		Game game = games.create(Games.quiz(1), host);
		UUID account = UUID.randomUUID();
		try (var threads = Executors.newFixedThreadPool(8)) {
			var tokens = threads.invokeAll(IntStream.range(0, 100)
					.<java.util.concurrent.Callable<String>>mapToObj(
							i -> () -> join(game, "n" + i, account).token)
					.toList()).stream().map(Future::resultNow).distinct().toList();

			assertThat(tokens).hasSize(1);
		}
		assertThat(game.players).hasSize(1);
	}

	@Test
	void theRunningGamesOfAnAccountAreThoseItHostsOrPlays() {
		UUID account = UUID.randomUUID();
		Game hosted = games.create(Games.quiz(1), account);
		clock.advance(java.time.Duration.ofSeconds(1));
		Game played = games.create(Games.quiz(1), host);
		Player place = join(played, "Anna", account);
		Game finished = games.create(Games.quiz(1), account);
		games.finish(finished.pin, finished.host.token);
		games.create(Games.quiz(1));

		assertThat(games.gamesOf(account)).containsExactly(
				new GameService.RunningGame(played.pin, "player", place.token, "Huvudstäder"),
				new GameService.RunningGame(hosted.pin, "host", hosted.host.token, "Huvudstäder"));

		games.removePlayer(played.pin, played.host.token, place.id);
		assertThat(games.gamesOf(account)).extracting(GameService.RunningGame::role).containsExactly("host");
	}

	@Test
	void aFailureToSaveDisturbsNoGame() {
		var publisher = new Recorder();
		var failing = new GameService(store, publisher, new PinThrottle(clock), clock, TestQuestionTypes.create(),
				result -> {
					throw new IllegalStateException("no");
				});
		Game game = failing.create(Games.quiz(1), host);
		failing.join(game.pin, UUID.randomUUID(), "Bo", "a");
		failing.advance(game.pin, game.host.token, GameState.Phase.LOBBY, 0);
		failing.advance(game.pin, game.host.token, GameState.Phase.QUESTION_OPEN, 1);

		failing.finish(game.pin, game.host.token);

		assertThat(game.phase).isEqualTo(GameState.Phase.FINISHED);
	}
}
