package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.TextChecks;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.result.FinishedGame;
import sunquizzed.result.GameResults;

class GameServiceTest {

	private static final QuizCopy QUIZ = Games.quiz(1);

	private final MutableClock clock = new MutableClock();
	private final InMemoryGameStore store = new InMemoryGameStore();
	private final Recorder publisher = new Recorder();
	private final PinThrottle throttle = new PinThrottle(clock);
	private final GameService games = new GameService(store, publisher, throttle, clock,
			TestQuestionTypes.create(), finished -> { });

	private int addresses;

	private String join(Game game, String nickname) {
		// An address of its own, as each address may only make so many players a minute.
		return games.join(game.pin, UUID.randomUUID(), nickname, "10.0.0." + addresses++);
	}

	private Player player(String token) {
		return (Player) store.findByToken(token).orElseThrow();
	}

	private static void assertRefused(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOfSatisfying(ApiException.class,
				refused -> assertThat(refused.code()).isEqualTo(code));
	}

	@Test
	void aGameTakesOnlySoManyJoinsInAll() {
		Game game = games.create(QUIZ);
		String stays = join(game, "stays");
		UUID anna = UUID.randomUUID();
		games.join(game.pin, UUID.randomUUID(), "Anna", "a", anna);
		for (int i = 2; i < GameService.MAX_JOINS; i++) {
			String token = join(game, "comes and goes");
			games.connect("session " + i, token);
			games.removePlayer(game.pin, game.host.token, player(token).id);
		}
		assertThat(game.players).hasSize(2);

		assertRefused(() -> join(game, "one more"), ErrorCode.GAME_FULL);

		// Those who are in come back as before: with their token, their join, or their account.
		assertThat(games.connect("again", stays).key).isEqualTo(player(stays).key);
		Player back = games.join(game.pin, UUID.randomUUID(), "", "a", anna);
		assertThat(back.nickname).isEqualTo("Anna");
	}

	@Test
	void anAccountThatKeepsJoiningDoesNotMakeTheGameGrowWithoutEnd() {
		Game game = games.create(QUIZ);
		UUID anna = UUID.randomUUID();
		Player first = games.join(game.pin, UUID.randomUUID(), "Anna", "a", anna);

		for (int i = 0; i < 2 * GameService.MAX_JOINS; i++) {
			assertThat(games.join(game.pin, UUID.randomUUID(), "Anna", "a", anna)).isSameAs(first);
		}

		assertThat(game.joins).hasSize(GameService.MAX_JOINS);
		join(game, "Bo");
	}

	@Test
	void anAccountKeepsOnlySoManyFinishedGames() {
		var waiting = new HashSet<UUID>();
		var service = new GameService(store, publisher, throttle, clock, TestQuestionTypes.create(), new GameResults() {
			@Override
			public void save(FinishedGame finished) {
			}

			@Override
			public boolean isPending(UUID gameId) {
				return waiting.contains(gameId);
			}
		});
		UUID anna = UUID.randomUUID();
		Game bos = service.create(QUIZ, UUID.randomUUID());
		service.finish(bos.pin, bos.host.token);
		var played = new ArrayList<Game>();
		for (int i = 0; i < 40; i++) {
			Game game = service.create(QUIZ, anna);
			service.finish(game.pin, game.host.token);
			played.add(game);
			if (i == 0) {
				// Its results are still on their way to the history.
				waiting.add(game.id);
			}
			clock.advance(Duration.ofSeconds(1));
		}

		// Ten that were kept when the last began, and that one, the one still waiting, and Bo's.
		assertThat(store.all()).containsExactlyInAnyOrderElementsOf(
				Stream.concat(Stream.of(bos, played.getFirst()), played.subList(29, 40).stream()).toList());
		assertRefused(() -> service.finish(played.get(1).pin, played.get(1).host.token), ErrorCode.GAME_NOT_FOUND);
	}

	@Test
	void anAccountHostsOnlySoManyUnfinishedGames() {
		UUID anna = UUID.randomUUID();
		var hosted = IntStream.range(0, GameService.MAX_GAMES_PER_HOST)
				.mapToObj(i -> games.create(QUIZ, anna))
				.toList();

		assertRefused(() -> games.create(QUIZ, anna), ErrorCode.TOO_MANY_GAMES);
		games.create(QUIZ, UUID.randomUUID());

		games.finish(hosted.getFirst().pin, hosted.getFirst().host.token);
		games.create(QUIZ, anna);
		assertRefused(() -> games.create(QUIZ, anna), ErrorCode.TOO_MANY_GAMES);
	}

	@Test
	void gamesOpenedAtOnceCannotTogetherPassTheLimit() throws Exception {
		UUID anna = UUID.randomUUID();
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var start = new CountDownLatch(1);
			var opened = IntStream.range(0, 50).mapToObj(i -> threads.submit(() -> {
				start.await();
				try {
					games.create(QUIZ, anna);
					return true;
				}
				catch (ApiException refused) {
					assertThat(refused.code()).isEqualTo(ErrorCode.TOO_MANY_GAMES);
					return false;
				}
			})).toList();
			start.countDown();
			int count = 0;
			for (var result : opened) {
				count += result.get() ? 1 : 0;
			}
			assertThat(count).isEqualTo(GameService.MAX_GAMES_PER_HOST);
		}
		assertThat(store.all()).hasSize(GameService.MAX_GAMES_PER_HOST);
	}

	@Test
	void connectionsOpenedAtOnceCannotTogetherPassTheLimitOfTheirToken() throws Exception {
		Game game = games.create(QUIZ);
		String bo = join(game, "Bo");
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var opened = IntStream.range(0, 50).mapToObj(i -> threads.submit(() -> {
				try {
					games.connect("session" + i, game.host.token);
					return true;
				}
				catch (ApiException refused) {
					assertThat(refused.code()).isEqualTo(ErrorCode.TOO_MANY_CONNECTIONS);
					return false;
				}
			})).toList();
			int count = 0;
			for (var result : opened) {
				count += result.get() ? 1 : 0;
			}
			assertThat(count).isEqualTo(GameService.MAX_CONNECTIONS_PER_TOKEN);
		}

		// Another token has its own, and one that closes makes room.
		games.connect("bo", bo);
		var taken = game.host.sessions.iterator().next();
		games.disconnected(taken);
		games.connect("again", game.host.token);
		assertRefused(() -> games.connect("more", game.host.token), ErrorCode.TOO_MANY_CONNECTIONS);
	}

	@Test
	void aPinIsNotReusedWhileAGameIsOpen() {
		var pins = new ArrayDeque<>(List.of("111111", "111111", "111111", "222222", "111111"));
		var service = new GameService(store, publisher, throttle, clock, TestQuestionTypes.create(), finished -> { },
				pins::remove);

		Game first = service.create(QUIZ);
		Game second = service.create(QUIZ);
		assertThat(List.of(first.pin, second.pin)).containsExactly("111111", "222222");
		assertThat(second.host.token).isNotEqualTo(first.host.token);

		clock.advance(GameService.HOST_ABSENCE);
		service.tick();
		assertThat(service.create(QUIZ).pin).isEqualTo("111111");
	}

	@Test
	void tokensHave256RandomBitsAndPinsSixDigits() {
		Game game = games.create(QUIZ);

		assertThat(game.pin).matches("[0-9]{6}");
		assertThat(game.host.token).matches("[A-Za-z0-9_-]{43}");
		assertThat(join(game, "Bo")).matches("[A-Za-z0-9_-]{43}").isNotEqualTo(game.host.token);
		// The name of the STOMP user is shown to the client, so it is neither of the other ids.
		assertThat(player(join(game, "Cy"))).satisfies(p -> assertThat(p.key).isNotEqualTo(p.id.toString())
				.isNotEqualTo(p.token));
	}

	@Test
	void theStateOfAPlayerAndOfTheHostHoldWhatEachMaySee() {
		Game game = games.create(QUIZ);
		Player bo = player(join(game, "  Bo\u00A0"));
		Player cy = player(join(game, "Cy"));
		Player di = player(join(game, "Di"));
		cy.points = 100;
		di.points = 100;

		var views = new GameViews(game, TestQuestionTypes.create(), clock.instant());

		assertThat(views.of(bo)).isEqualTo(new GameState(3, "player", GameState.Phase.LOBBY, "Huvudstäder", 0, 1, 3,
				null, null, new GameState.Me("Bo", 0, 3), null, null, null, null, null, null, null, null, null, null, null, null));
		assertThat(views.of(cy).me()).isEqualTo(new GameState.Me("Cy", 100, 1));
		assertThat(views.of(di).me().rank()).isEqualTo(1);
		assertThat(views.of(game.host)).isEqualTo(new GameState(3, "host", GameState.Phase.LOBBY, "Huvudstäder", 0, 1,
				3, null, null, null, null, null, null, null, null, null,
				List.of(new GameState.PlayerEntry(bo.id, "Bo", true), new GameState.PlayerEntry(cy.id, "Cy", true),
						new GameState.PlayerEntry(di.id, "Di", true)),
				null, null, null, null, null));
	}

	@Test
	void aLockedGameTakesNobodyNewAndKeepsThoseWhoAreIn() {
		Game game = games.create(QUIZ);
		UUID account = UUID.randomUUID();
		UUID annasJoin = UUID.randomUUID();
		Player anna = games.join(game.pin, annasJoin, "Anna", "a", account);
		String bo = join(game, "Bo");
		UUID cysJoin = UUID.randomUUID();
		String cy = games.join(game.pin, cysJoin, "Cy", "b");
		games.removePlayer(game.pin, game.host.token, player(cy).id);

		assertRefused(() -> games.lock(game.pin, bo, true), ErrorCode.NOT_ALLOWED);
		games.lock(game.pin, game.host.token, true);

		UUID late = UUID.randomUUID();
		assertRefused(() -> games.join(game.pin, late, "Di", "c"), ErrorCode.GAME_LOCKED);
		assertRefused(() -> games.join(game.pin, cysJoin, "Cy", "b"), ErrorCode.PLAYER_REMOVED);
		assertRefused(() -> games.join(game.pin, UUID.randomUUID(), "Cy", "b"), ErrorCode.GAME_LOCKED);
		// Bo's phone was never here yet, the account comes from another browser, and Anna's retries.
		games.connect("back", bo);
		assertThat(games.join(game.pin, UUID.randomUUID(), "", "a", account)).isSameAs(anna);
		assertThat(games.join(game.pin, annasJoin, "Anna", "a", account)).isSameAs(anna);
		var views = new GameViews(game, TestQuestionTypes.create(), clock.instant());
		assertThat(views.of(game.host).locked()).isTrue();
		assertThat(views.of(anna).locked()).isNull();

		games.lock(game.pin, game.host.token, false);
		games.join(game.pin, late, "Di", "c");
		assertThat(game.players).hasSize(3);
	}

	@Test
	void joiningAfterTheStartTakesPartFromTheNextQuestion() {
		Game game = games.create(QUIZ);
		assertThat(player(join(game, "early")).firstQuestion).isEqualTo(1);

		games.advance(game.pin, game.host.token, GameState.Phase.LOBBY, 0);

		assertThat(player(join(game, "late")).firstQuestion).isEqualTo(2);
	}

	@Test
	void aFinishedGameTakesNoNewPlayersButAnswersARetry() {
		Game game = games.create(QUIZ);
		UUID joinId = UUID.randomUUID();
		String token = games.join(game.pin, joinId, "Bo", "a");
		games.finish(game.pin, game.host.token);

		assertRefused(() -> join(game, "Cy"), ErrorCode.GAME_FINISHED);
		assertThat(games.join(game.pin, joinId, "Bo", "a")).isEqualTo(token);
	}

	@Test
	void theJoinIdIsCheckedBeforeTheNicknameAndAFullGame() {
		Game game = games.create(QUIZ);
		UUID joinId = UUID.randomUUID();
		String token = games.join(game.pin, joinId, "Bo", "a");
		IntStream.range(1, GameService.MAX_PLAYERS).forEach(i -> join(game, "p" + i));

		assertRefused(() -> join(game, "one more"), ErrorCode.GAME_FULL);
		assertThat(games.join(game.pin, joinId, "Bo", "a")).isEqualTo(token);
		assertThat(games.join(game.pin, joinId, "", "a")).isEqualTo(token);

		games.removePlayer(game.pin, game.host.token, player(token).id);
		assertRefused(() -> games.join(game.pin, joinId, "Bo", "a"), ErrorCode.PLAYER_REMOVED);
		// The place and the nickname are free for someone else.
		assertThat(join(game, "Bo")).isNotEqualTo(token);
	}

	@Test
	void playersJoiningAtTheSameInstantNeitherOverfillNorShareANickname() throws Exception {
		Game game = games.create(QUIZ);
		IntStream.range(0, 150).forEach(i -> join(game, "p" + i));

		var results = atOnce(IntStream.range(0, 120)
				.<Callable<String>>mapToObj(i -> () -> attempt(() -> join(game, "n" + i / 2)))
				.toList());

		// 50 places left, for 60 different nicknames, each asked for twice.
		assertThat(results).filteredOn("ok"::equals).hasSize(50);
		assertThat(results).allMatch(result -> List.of("ok", "game_full", "nickname_taken").contains(result));
		assertThat(game.players).hasSize(GameService.MAX_PLAYERS);
		assertThat(game.players.values()).extracting(p -> TextChecks.caseless(p.nickname)).doesNotHaveDuplicates();
		assertThat(game.revision).isEqualTo(GameService.MAX_PLAYERS);
	}

	@Test
	void theSameJoinSentManyTimesAtOnceGivesOnePlayer() throws Exception {
		Game game = games.create(QUIZ);
		UUID joinId = UUID.randomUUID();

		var tokens = atOnce(IntStream.range(0, 50)
				.<Callable<String>>mapToObj(i -> () -> games.join(game.pin, joinId, "Bo", "a"))
				.toList());

		assertThat(tokens).containsOnly(tokens.getFirst());
		assertThat(game.players).hasSize(1);
	}

	@Test
	void aConnectionRacingARemovalIsAlwaysEnded() throws Exception {
		Game game = games.create(QUIZ);
		for (int i = 0; i < 100; i++) {
			String session = "s" + i;
			String token = join(game, "p" + i);
			UUID id = player(token).id;

			var results = atOnce(List.of(() -> attempt(() -> games.connect(session, token)), () -> {
				games.removePlayer(game.pin, game.host.token, id);
				return "removed";
			}));

			assertThat(games.isConnected(session)).isFalse();
			if (results.getFirst().equals("ok")) {
				assertThat(publisher.refusals).contains(session + " player_removed");
			}
			else {
				assertThat(results.getFirst()).isEqualTo("player_removed");
			}
		}
	}

	@Test
	void aPlayerCountsAsConnectedForTenSecondsAfterJoiningOrLosingTheLastConnection() {
		Game game = games.create(QUIZ);
		games.connect("host", game.host.token);
		String token = join(game, "Bo");
		Player bo = player(token);
		assertThat(publisher.last().players()).extracting(GameState.PlayerEntry::connected).containsExactly(true);

		clock.advance(Duration.ofSeconds(10).minusMillis(1));
		games.tick();
		assertThat(bo.connected).isTrue();
		clock.advance(Duration.ofMillis(1));
		games.tick();
		assertThat(publisher.last().players()).extracting(GameState.PlayerEntry::connected).containsExactly(false);

		games.connect("tab1", token);
		games.connect("tab2", token);
		assertThat(publisher.last().players()).extracting(GameState.PlayerEntry::connected).containsExactly(true);
		games.disconnected("tab1");
		clock.advance(Duration.ofMinutes(1));
		games.tick();
		assertThat(bo.connected).isTrue();

		games.disconnected("tab2");
		clock.advance(Duration.ofSeconds(5));
		// Told again, which must not start the ten seconds over.
		games.disconnected("tab2");
		int sent = publisher.states.size();
		games.tick();
		assertThat(publisher.states).hasSize(sent);
		clock.advance(Duration.ofSeconds(5));
		games.tick();
		assertThat(bo.connected).isFalse();
		assertThat(publisher.states).hasSize(sent + 1);
		assertThat(publisher.states).extracting(s -> s.state().revision()).isSorted();
	}

	@Test
	void subscribingSendsTheStateToThatConnectionOnly() {
		Game game = games.create(QUIZ);
		games.connect("host", game.host.token);

		games.subscribed("host");
		games.subscribed("unknown");

		assertThat(publisher.states).singleElement().satisfies(sent -> {
			assertThat(sent.sessionId()).isEqualTo("host");
			assertThat(sent.to()).isSameAs(game.host);
		});
	}

	@Test
	void aGameIsRemovedThirtyMinutesAfterTheHostWasLastConnected() {
		Game game = games.create(QUIZ);
		String token = join(game, "Bo");
		games.connect("bo", token);
		games.connect("host", game.host.token);
		clock.advance(Duration.ofHours(2));
		games.tick();
		games.disconnected("host");

		clock.advance(GameService.HOST_ABSENCE.minusMillis(1));
		games.tick();
		assertThat(store.findByPin(game.pin)).contains(game);
		clock.advance(Duration.ofMillis(1));
		games.tick();

		assertThat(store.all()).isEmpty();
		assertThat(store.findByToken(token)).isEmpty();
		assertThat(store.findByToken(game.host.token)).isEmpty();
		assertThat(publisher.refusals).containsExactly("bo game_not_found");
		assertThat(games.isConnected("bo")).isFalse();
		assertRefused(() -> games.connect("again", token), ErrorCode.GAME_NOT_FOUND);
		assertRefused(() -> join(game, "Cy"), ErrorCode.GAME_NOT_FOUND);
	}

	@Test
	void aGameIsRemovedADayAfterItsCreationEvenWithTheHostThere() {
		Game game = games.create(QUIZ);
		games.connect("host", game.host.token);

		clock.advance(GameService.MAX_AGE.minusMillis(1));
		games.tick();
		assertThat(store.all()).containsExactly(game);
		clock.advance(Duration.ofMillis(1));
		games.tick();

		assertThat(store.all()).isEmpty();
		assertThat(publisher.refusals).containsExactly("host game_not_found");
	}

	@Test
	void onlyTheHostOfTheGameRemovesPlayers() {
		Game game = games.create(QUIZ);
		Game other = games.create(QUIZ);
		String bo = join(game, "Bo");
		String cy = join(game, "Cy");
		UUID id = player(bo).id;

		assertRefused(() -> games.removePlayer(game.pin, null, id), ErrorCode.GAME_NOT_FOUND);
		assertRefused(() -> games.removePlayer(game.pin, "guess", id), ErrorCode.GAME_NOT_FOUND);
		assertRefused(() -> games.removePlayer(game.pin, other.host.token, id), ErrorCode.GAME_NOT_FOUND);
		assertRefused(() -> games.removePlayer(game.pin, cy, id), ErrorCode.NOT_ALLOWED);
		assertRefused(() -> games.removePlayer(game.pin, bo, id), ErrorCode.NOT_ALLOWED);
		assertThat(game.players).hasSize(2);

		// The other game's host cannot reach this game's player through their own game either.
		games.removePlayer(other.pin, other.host.token, id);
		assertThat(game.players).hasSize(2);

		games.removePlayer(game.pin, game.host.token, id);
		games.removePlayer(game.pin, game.host.token, id);
		assertThat(game.players).hasSize(1);
		assertRefused(() -> games.removePlayer(game.pin, bo, id), ErrorCode.PLAYER_REMOVED);
		assertRefused(() -> games.connect("s", bo), ErrorCode.PLAYER_REMOVED);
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
