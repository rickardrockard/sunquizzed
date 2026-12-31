package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import java.net.http.WebSocketHandshakeException;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletionException;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import tools.jackson.databind.JsonNode;

/** Live games over REST and a real WebSocket, with a real PostgreSQL. */
@Testcontainers
class LiveGameTest extends LiveTest {


	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	@Autowired
	private GameStore store;

	@Autowired
	private GameService games;

	@Autowired
	private JdbcClient jdbc;

	private static String otherPin(String pin) {
		return pin.equals("000000") ? "000001" : "000000";
	}

	private static List<String> nicknames(JsonNode state) {
		return state.path("players").valueStream().map(player -> player.path("nickname").asString()).toList();
	}

	private static List<Boolean> connected(JsonNode state) {
		return state.path("players").valueStream().map(player -> player.path("connected").asBoolean()).toList();
	}

	// Creating

	@Test
	void aGameKeepsTheQuizAsItWasWhenTheGameWasCreated() throws Exception {
		String quizId = quiz(2);
		var response = create(quizId);
		assertThat(response.statusCode()).isEqualTo(201);
		assertThat(json(response).propertyNames()).containsExactlyInAnyOrder("pin", "token");
		String pin = json(response).path("pin").asString();
		assertThat(pin).matches("[0-9]{6}");
		var copy = store.findByPin(pin).orElseThrow().quiz;

		call("PATCH", "/api/quizzes/" + quizId + "?version=3", null, "{\"title\":\"Renamed\"}");
		assertThat(call("DELETE", "/api/quizzes/" + quizId + "?version=4", null, null).statusCode()).isEqualTo(204);

		JsonNode state = subscribed(json(response).path("token").asString()).state();
		assertThat(state).isEqualTo(JSON.readTree("""
				{"revision":0,"role":"host","state":"LOBBY","quizTitle":"Huvudstäder",
				 "questionNumber":0,"questionCount":2,"playerCount":0,"players":[]}"""));
		assertThat(store.findByPin(pin).orElseThrow().quiz).isSameAs(copy);
		assertThat(copy.questions()).hasSize(2)
				.allSatisfy(question -> assertThat(question.values().scoring())
						.isEqualTo(JSON.readTree("{\"correct\":[\"a\"]}")));
	}

	@Test
	void gamesAreRefusedForQuizzesThatCannotBePlayed() throws Exception {
		assertProblem(call("POST", "/api/games", null, "{}"), 400,
				"""
				{"status":400,"title":"Bad Request","code":"validation_failed",
				 "errors":[{"pointer":"/quizId","code":"required"}]}""");
		for (String body : new String[] { "{\"quizId\":\"1-1-1-1-1\"}", "{\"quizId\":5}", "nonsense", "null" }) {
			assertProblem(call("POST", "/api/games", null, body), 400, "Bad Request", "malformed_request");
		}
		assertProblem(create(UUID.randomUUID().toString()), 404, "Not Found", "quiz_not_found");
		assertProblem(create(quiz(0)), 409, "Conflict", "quiz_not_playable");

		String quizId = quiz(1);
		UUID type = UUID.randomUUID();
		jdbc.sql("""
				INSERT INTO question_type VALUES (?, 'Pin on a map',
				 '{"content":[],"input":{"block":"map"},"scoring":{"block":"distance"}}', 1, now())""")
				.param(type)
				.update();
		jdbc.sql("UPDATE question SET type_id = ? WHERE quiz_id = ?::uuid").params(type, quizId).update();
		try {
			assertProblem(create(quizId), 409, "Conflict", "quiz_not_playable");
		}
		finally {
			jdbc.sql("DELETE FROM quiz WHERE id = ?::uuid").param(quizId).update();
			jdbc.sql("DELETE FROM question_type WHERE id = ?").param(type).update();
		}
	}

	// Joining

	@Test
	void joiningFollowsTheContract() throws Exception {
		OpenGame game = openGame();
		String joinId = UUID.randomUUID().toString();

		assertProblem(join(otherPin(game.pin()), joinId, "Åsa"), 404, "Not Found", "game_not_found");
		assertProblem(join("abc", joinId, "Åsa"), 404, "Not Found", "game_not_found");
		assertNicknameFault(join(game.pin(), joinId, ""), "{\"pointer\":\"/nickname\",\"code\":\"required\"}");
		assertNicknameFault(join(game.pin(), joinId, "\u00A0  "),
				"{\"pointer\":\"/nickname\",\"code\":\"required\"}");
		assertNicknameFault(join(game.pin(), joinId, "\u200B"), "{\"pointer\":\"/nickname\",\"code\":\"invalid\"}");
		assertNicknameFault(join(game.pin(), joinId, "a".repeat(21)),
				"{\"pointer\":\"/nickname\",\"code\":\"too_long\",\"params\":{\"max\":20}}");

		var first = join(game.pin(), joinId, "Åsa");
		assertThat(first.statusCode()).isEqualTo(201);
		assertThat(json(first).propertyNames()).containsExactly("token");
		// A retry after a lost response, even with another nickname.
		assertThat(join(game.pin(), joinId, "Åsa").body()).isEqualTo(first.body());
		assertThat(join(game.pin(), joinId, "").body()).isEqualTo(first.body());
		assertProblem(join(game.pin(), UUID.randomUUID().toString(), "  åSA "), 409, "Conflict",
				"nickname_taken");
		assertThat(store.findByPin(game.pin()).orElseThrow().players).hasSize(1);
	}

	private void assertNicknameFault(HttpResponse<String> response, String fault) {
		assertProblem(response, 400,
				"{\"status\":400,\"title\":\"Bad Request\",\"code\":\"validation_failed\",\"errors\":[%s]}"
						.formatted(fault));
	}

	@Test
	void theTwoWaysToWriteANicknameAreOne() throws Exception {
		OpenGame game = openGame();
		String composed = "\u00C5sa";
		String decomposed = "A\u030Asa";

		joined(game, decomposed);

		assertProblem(join(game.pin(), UUID.randomUUID().toString(), composed), 409, "Conflict", "nickname_taken");
		assertProblem(join(game.pin(), UUID.randomUUID().toString(), "a\u030Asa"), 409, "Conflict",
				"nickname_taken");
		assertThat(nicknames(subscribed(game.host()).state())).containsExactly(composed);
	}

	@Test
	void malformedJoinsAreRefused() throws Exception {
		OpenGame game = openGame();
		String path = "/api/games/" + game.pin() + "/players";

		assertProblem(call("POST", path, null, "{\"nickname\":\"Bo\"}"), 400, """
				{"status":400,"title":"Bad Request","code":"validation_failed",
				 "errors":[{"pointer":"/joinId","code":"required"}]}""");
		for (String body : new String[] { "{\"joinId\":\"x\",\"nickname\":\"Bo\"}",
				"{\"joinId\":1,\"nickname\":\"Bo\"}",
				"{\"joinId\":\"%s\",\"nickname\":7}".formatted(UUID.randomUUID()), "[]", "{" }) {
			assertProblem(call("POST", path, null, body), 400, "Bad Request", "malformed_request");
		}
		assertThat(store.findByPin(game.pin()).orElseThrow().players).isEmpty();
	}

	@Test
	void aStartedGameCanBeJoinedButAFinishedOneCannot() throws Exception {
		OpenGame open = openGame();
		joined(open, "early");
		games.advance(open.pin(), open.host(), GameState.Phase.LOBBY, 0);

		Joiner late = joined(open, "late");

		JsonNode state = subscribed(late.token()).state();
		assertThat(state.path("state").asString()).isEqualTo("QUESTION_OPEN");
		assertThat(state.path("playing").asBoolean()).isFalse();

		games.finish(open.pin(), open.host());
		assertProblem(join(open.pin(), UUID.randomUUID().toString(), "too late"), 409, "Conflict",
				"game_finished");
	}

	// Seeing and reconnecting

	@Test
	void theHostSeesPlayersJoinLeaveAndComeBack() throws Exception {
		OpenGame game = openGame();
		LiveClient host = subscribed(game.host());
		assertThat(host.state().path("players")).isEmpty();

		Joiner bo = joined(game, "Bo");
		JsonNode joined = host.state();
		assertThat(nicknames(joined)).containsExactly("Bo");
		assertThat(connected(joined)).containsExactly(true);
		assertThat(joined.at("/players/0").propertyNames()).containsExactlyInAnyOrder("id", "nickname",
				"connected");
		// Neither the secret of the join nor the token is shown to the host.
		assertThat(joined.toString()).doesNotContain(bo.joinId(), bo.token());

		LiveClient player = subscribed(bo.token());
		player.state();
		player.close();
		awaitNoSessions(bo.token());
		clock.advance(Duration.ofSeconds(10));
		JsonNode left = host.state();
		assertThat(connected(left)).containsExactly(false);
		assertThat(left.path("revision").asInt()).isGreaterThan(joined.path("revision").asInt());

		subscribed(bo.token()).state();
		assertThat(connected(host.state())).containsExactly(true);
	}

	private void awaitNoSessions(String token) throws InterruptedException {
		awaitNoSessions(token, Duration.ofSeconds(10));
	}

	private void awaitNoSessions(String token, Duration within) throws InterruptedException {
		Participant participant = store.findByToken(token).orElseThrow();
		long deadline = System.nanoTime() + within.toNanos();
		while (true) {
			participant.game.lock.lock();
			try {
				if (participant.sessions.isEmpty()) {
					return;
				}
			}
			finally {
				participant.game.lock.unlock();
			}
			assertThat(System.nanoTime()).as("the connection is noticed as closed").isLessThan(deadline);
			Thread.sleep(10);
		}
	}

	@Test
	void reconnectingGivesTheSameIdentityAndTheCurrentState() throws Exception {
		OpenGame game = openGame();
		Joiner bo = joined(game, "Bo");
		LiveClient first = subscribed(bo.token());
		JsonNode before = first.state();
		assertThat(before).isEqualTo(JSON.readTree("""
				{"revision":1,"role":"player","state":"LOBBY","quizTitle":"Huvudstäder",
				 "questionNumber":0,"questionCount":2,"playerCount":1,
				 "me":{"nickname":"Bo","points":0,"rank":1}}"""));
		first.close();

		joined(game, "Cy");
		JsonNode after = subscribed(bo.token()).state();
		assertThat(after.path("me")).isEqualTo(before.path("me"));
		// Nothing about anyone else.
		assertThat(after.toString()).doesNotContain("Cy", "players", "correct");

		LiveClient host = subscribed(game.host());
		assertThat(nicknames(host.state())).containsExactly("Bo", "Cy");
		host.close();
		LiveClient again = subscribed(game.host());
		JsonNode current = again.state();
		assertThat(current.path("role").asString()).isEqualTo("host");
		assertThat(nicknames(current)).containsExactly("Bo", "Cy");

		// A second tab is the same participant, and both are told.
		LiveClient tab = subscribed(game.host());
		tab.state();
		joined(game, "Di");
		assertThat(nicknames(again.state())).containsExactly("Bo", "Cy", "Di");
		assertThat(nicknames(tab.state())).containsExactly("Bo", "Cy", "Di");
	}

	@Test
	void everyOneOfManyNewSubscriptionsGetsTheState() throws Exception {
		OpenGame game = openGame();
		List<String> tokens = IntStream.range(0, 100).mapToObj(i -> {
			try {
				return joined(game, "p" + i).token();
			}
			catch (Exception exception) {
				throw new IllegalStateException(exception);
			}
		}).toList();

		List<LiveClient> all = tokens.parallelStream().map(token -> LiveClient.subscribed(port(), token)).toList();
		clients.addAll(all);

		for (int i = 0; i < all.size(); i++) {
			assertThat(all.get(i).state().at("/me/nickname").asString()).isEqualTo("p" + i);
		}
	}

	@Test
	void playersJoiningAtTheSameInstantAllReachTheHost() throws Exception {
		OpenGame game = openGame();
		LiveClient host = subscribed(game.host());
		host.state();

		var http = HttpClient.newHttpClient();
		var responses = IntStream.range(0, 150).mapToObj(i -> {
			// Each of the last 50 asks for a nickname that one of the others asks for.
			String body = "{\"joinId\":\"%s\",\"nickname\":\"p%d\"}".formatted(UUID.randomUUID(), i % 100);
			return http.sendAsync(request("POST", "/api/games/" + game.pin() + "/players", body).build(),
					HttpResponse.BodyHandlers.ofString());
		}).toList().stream().map(java.util.concurrent.CompletableFuture::join).toList();

		assertThat(responses).filteredOn(r -> r.statusCode() == 201).hasSize(100);
		assertThat(responses).filteredOn(r -> r.statusCode() != 201)
				.allSatisfy(r -> assertProblem(r, 409, "Conflict", "nickname_taken"));
		JsonNode state = host.stateWhere(s -> s.path("revision").asInt() == 100);
		assertThat(nicknames(state)).hasSize(100).doesNotHaveDuplicates();
	}

	@Test
	void heartbeatsAreAgreedOnBothWays() throws Exception {
		OpenGame game = openGame();
		LiveClient client = open();

		client.send("CONNECT\naccept-version:1.2\nhost:localhost\nheart-beat:5000,5000\npasscode:" + game.host()
				+ "\n\n");

		assertThat(client.next().headers()).containsEntry("heart-beat", "5000,5000").containsEntry("version",
				"1.2");
	}

	// Clients that misbehave

	@Test
	void aTokenHasOnlySoManyConnections() throws Exception {
		OpenGame game = openGame();
		for (int i = 0; i < GameService.MAX_CONNECTIONS_PER_TOKEN; i++) {
			subscribed(game.host()).state();
		}

		LiveClient more = open();
		more.sendConnect(game.host());

		more.assertRefused("too_many_connections");
	}

	@Test
	void aConnectionThatShowsNoTokenIsClosed() throws Exception {
		OpenGame game = openGame();
		LiveClient host = subscribed(game.host());
		host.state();
		LiveClient silent = open();
		// One that talks, but never gets to the point.
		LiveClient talking = open();
		talking.subscribe("/user/queue/game");
		silent.assertNothing();

		clock.advance(SilentConnections.TIME_TO_SHOW_TOKEN);

		silent.assertClosedWithoutState();
		talking.assertClosedWithoutState();
		joined(game, "Bo");
		assertThat(nicknames(host.stateWhere(s -> !nicknames(s).isEmpty()))).containsExactly("Bo");
	}

	@Test
	void aClosedConnectionIsNotHeldOpenForTheClient() throws Exception {
		try (var socket = new java.net.Socket("localhost", port())) {
			socket.getOutputStream()
					.write(("GET /api/live HTTP/1.1\r\nHost: localhost:" + port() + "\r\nUpgrade: websocket\r\n"
							+ "Connection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
							+ "Sec-WebSocket-Version: 13\r\n\r\n").getBytes(java.nio.charset.StandardCharsets.US_ASCII));
			var received = socket.getInputStream();
			assertThat(received.read()).isEqualTo('H');
			Thread.sleep(500);
			clock.advance(SilentConnections.TIME_TO_SHOW_TOKEN);

			// The client answers nothing, and the connection ends all the same.
			socket.setSoTimeout(15_000);
			received.readAllBytes();
		}
	}

	@Test
	void clientsThatDoNotReadDoNotHoldUpOtherGames() throws Exception {
		// More of them than Spring's own pool for outgoing messages has threads.
		int count = 2 * Runtime.getRuntime().availableProcessors() + 4;
		// As many games as it takes: one token has only so many connections.
		var big = new java.util.ArrayList<OpenGame>();
		for (int i = 0; i < count; i += GameService.MAX_CONNECTIONS_PER_TOKEN) {
			OpenGame game = openGame();
			for (int j = 0; j < GameService.MAX_PLAYERS; j++) {
				games.join(game.pin(), UUID.randomUUID(), "a player named %05d".formatted(j), "test " + j);
			}
			big.add(game);
		}
		var stalled = new java.util.ArrayList<StalledClient>();
		try {
			for (int i = 0; i < count; i++) {
				stalled.add(new StalledClient(port(), big.get(i / GameService.MAX_CONNECTIONS_PER_TOKEN).host()));
			}
			// Each change sends the host's 20 kB to each of them: far more than the buffers hold.
			for (OpenGame open : big) {
				Game game = store.findByPin(open.pin()).orElseThrow();
				for (int i = 0; i < 200; i++) {
					UUID last = List.copyOf(playerIds(game)).getLast();
					games.removePlayer(open.pin(), open.host(), last);
					games.join(open.pin(), UUID.randomUUID(), "a new player %05d".formatted(i), "test " + i);
				}
			}
			Thread.sleep(1000);

			long start = System.nanoTime();
			OpenGame other = openGame();
			LiveClient host = subscribed(other.host());
			host.state();
			joined(other, "Bo");
			assertThat(nicknames(host.state())).containsExactly("Bo");
			assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(5));

			// The server gives up on them, and so frees what waits to be sent to them.
			for (OpenGame open : big) {
				awaitNoSessions(open.host(), Duration.ofSeconds(60));
			}
		}
		finally {
			for (StalledClient client : stalled) {
				client.close();
			}
		}
	}

	private static java.util.Set<UUID> playerIds(Game game) {
		game.lock.lock();
		try {
			return new java.util.LinkedHashSet<>(game.players.keySet());
		}
		finally {
			game.lock.unlock();
		}
	}

	@Test
	void statesReachAClientInTheOrderOfTheChanges() throws Exception {
		OpenGame game = openGame();
		Game live = store.findByPin(game.pin()).orElseThrow();
		for (int i = 0; i < GameService.MAX_PLAYERS; i++) {
			games.join(game.pin(), UUID.randomUUID(), "p" + i, "test");
		}
		LiveClient host = subscribed(game.host());
		int last = host.state().path("revision").asInt();

		// Read in batches: a client that falls too far behind is dropped by the server.
		for (int batch = 0; batch < 30; batch++) {
			for (int i = 0; i < 10; i++) {
				UUID oldest = playerIds(live).iterator().next();
				games.removePlayer(game.pin(), game.host(), oldest);
				games.join(game.pin(), UUID.randomUUID(), "new %d %d".formatted(batch, i), "test " + batch);
			}
			for (int i = 0; i < 20; i++) {
				int revision = host.state().path("revision").asInt();
				assertThat(revision).isEqualTo(last + 1);
				last = revision;
			}
		}
	}

	@ParameterizedTest
	@ValueSource(booleans = { false, true })
	void aConnectionSubscribesOnlyOnce(boolean unsubscribedInBetween) throws Exception {
		OpenGame game = openGame();
		LiveClient client = subscribed(game.host());
		client.state();
		if (unsubscribedInBetween) {
			client.send("UNSUBSCRIBE\nid:" + "/user/queue/game".hashCode() + "\n\n");
		}

		client.send("SUBSCRIBE\nid:another\ndestination:/user/queue/game\n\n");

		client.assertRefused("not_allowed");
	}

	// Removing

	@Test
	void aRemovedPlayerIsDisconnectedAndCannotReturn() throws Exception {
		OpenGame game = openGame();
		LiveClient host = subscribed(game.host());
		host.state();
		Joiner bo = joined(game, "Bo");
		String id = host.state().at("/players/0/id").asString();
		LiveClient player = subscribed(bo.token());
		player.state();
		LiveClient tab = subscribed(bo.token());
		tab.state();

		var removed = call("DELETE", "/api/games/" + game.pin() + "/players/" + id, game.host(), null);

		assertThat(removed.statusCode()).isEqualTo(204);
		assertThat(removed.body()).isEmpty();
		player.assertRefused("player_removed");
		tab.assertRefused("player_removed");
		assertThat(host.stateWhere(s -> s.path("players").isEmpty()).path("players")).isEmpty();
		LiveClient back = open();
		back.sendConnect(bo.token());
		back.assertRefused("player_removed");
		assertProblem(join(game.pin(), bo.joinId(), "Bo"), 403, "Forbidden", "player_removed");
		assertProblem(call("DELETE", "/api/games/" + game.pin() + "/players/" + id, bo.token(), null), 403,
				"Forbidden", "player_removed");
		assertThat(call("DELETE", "/api/games/" + game.pin() + "/players/" + id, game.host(), null).statusCode())
				.isEqualTo(204);
	}

	// Roles

	@Test
	void restRefusesWhoeverIsNotTheHostOfThisGame() throws Exception {
		OpenGame game = openGame();
		OpenGame other = openGame();
		Joiner bo = joined(game, "Bo");
		Joiner cy = joined(game, "Cy");
		String id = ((Player) store.findByToken(bo.token()).orElseThrow()).id.toString();
		String path = "/api/games/" + game.pin() + "/players/" + id;

		assertProblem(call("DELETE", path, cy.token(), null), 403, "Forbidden", "not_allowed");
		assertProblem(call("DELETE", path, bo.token(), null), 403, "Forbidden", "not_allowed");
		for (String token : new String[] { null, "", "guess", other.host(), bo.joinId() }) {
			assertProblem(call("DELETE", path, token, null), 404, "Not Found", "game_not_found");
		}
		assertProblem(call("DELETE", "/api/games/" + other.pin() + "/players/" + id, game.host(), null), 404,
				"Not Found", "game_not_found");
		// A token in the URL is not looked at.
		assertProblem(call("DELETE", path + "?Game-Token=" + game.host(), null, null), 404, "Not Found",
				"game_not_found");
		assertProblem(call("DELETE", "/api/games/" + game.pin() + "/players/nobody", game.host(), null), 400,
				"Bad Request", "malformed_request");
		// The host of another game, in their own game, cannot reach a player of this one.
		assertThat(call("DELETE", "/api/games/" + other.pin() + "/players/" + id, other.host(), null).statusCode())
				.isEqualTo(204);
		assertThat(store.findByPin(game.pin()).orElseThrow().players).hasSize(2);
	}

	@Test
	void aConnectionNeedsTheTokenOfAParticipant() throws Exception {
		OpenGame game = openGame();
		Joiner bo = joined(game, "Bo");

		for (String token : new String[] { null, "", "guess", game.pin(), bo.joinId() }) {
			LiveClient client = open();
			client.sendConnect(token);
			client.assertRefused("game_not_found");
		}
	}

	@ParameterizedTest
	@ValueSource(strings = { "/queue/game", "/queue/**", "/queue/*", "/**", "/user/**", "/user/queue/*",
			"/user/queue/game/", "/user/queue/game/**", "/topic/game", "/queue/game-user1",
			"/user/{victim}/queue/game", "" })
	void aClientCanSubscribeToNothingButItsOwnState(String destination) throws Exception {
		OpenGame game = openGame();
		LiveClient host = open();
		String victim = host.connect(game.host()).headers().get("user-name");
		host.subscribe("/user/queue/game");
		host.state();
		LiveClient attacker = open();
		attacker.connect(joined(game, "Eve").token());
		host.state();

		attacker.subscribe(destination.replace("{victim}", victim));

		attacker.assertRefused("not_allowed");
		joined(game, "Bo");
		assertThat(nicknames(host.state())).containsExactly("Eve", "Bo");
	}

	/** Refusals that come right after another frame: see {@link ErrorLastInterceptor}. */
	@Test
	void noRefusalIsLost() throws Exception {
		OpenGame game = openGame();
		for (int i = 0; i < 500; i++) {
			try (LiveClient client = LiveClient.open(port())) {
				client.connect(game.host());
				client.subscribe("/topic/game");
				client.assertRefused("not_allowed");
			}
		}
	}

	@ParameterizedTest
	@ValueSource(strings = { "SEND\ndestination:/user/queue/game\n\n{}",
			"SEND\ndestination:/user/{victim}/queue/game\n\n{\"revision\":999}",
			"SEND\ndestination:/queue/game\n\n{}", "SEND\ndestination:/queue/**\n\n{}",
			"SEND\ndestination:/app/game\n\n{}", "BEGIN\ntransaction:1\n\n", "COMMIT\ntransaction:1\n\n",
			"ACK\nid:1\n\n", "NACK\nid:1\n\n" })
	void aClientCanSendNothing(String frame) throws Exception {
		OpenGame game = openGame();
		LiveClient host = open();
		String victim = host.connect(game.host()).headers().get("user-name");
		host.subscribe("/user/queue/game");
		host.state();
		LiveClient attacker = open();
		attacker.connect(joined(game, "Eve").token());
		attacker.subscribe("/user/queue/game");
		attacker.state();
		host.state();

		attacker.send(frame.replace("{victim}", victim));

		attacker.assertRefused("not_allowed");
		host.assertNothing();
	}

	@Test
	void aConnectionCannotChangeWhoItIs() throws Exception {
		OpenGame game = openGame();
		LiveClient client = open();
		client.connect(joined(game, "Eve").token());

		client.sendConnect(game.host());

		// Refused by Spring itself: without one of our codes, and its ERROR can get lost.
		client.assertClosedWithoutState();
	}

	@Test
	void nothingCanBeSubscribedToBeforeConnecting() {
		LiveClient client = open();

		client.subscribe("/user/queue/game");

		assertThat(client.next().command()).isEqualTo("ERROR");
		client.assertNothing();
	}

	@Test
	void onlyPagesOfTheSameOriginMayConnect() {
		clients.add(LiveClient.open(port(), "http://localhost:" + port()));
		for (String origin : new String[] { "https://evil.example.com", "http://localhost:1", "null" }) {
			assertThatThrownBy(() -> LiveClient.open(port(), origin)).as(origin)
					.isInstanceOf(CompletionException.class)
					.cause()
					.isInstanceOfSatisfying(WebSocketHandshakeException.class,
							refused -> assertThat(refused.getResponse().statusCode()).isEqualTo(403));
		}
	}

	// PINs and endings

	@Test
	void guessingPinsIsSlowedDownButNothingElseIs() throws Exception {
		OpenGame game = openGame();
		Joiner bo = joined(game, "Bo");
		for (int i = 0; i < 100; i++) {
			assertProblem(join(otherPin(game.pin()), bo.joinId(), "x"), 404, "Not Found", "game_not_found");
		}

		assertProblem(join(otherPin(game.pin()), bo.joinId(), "x"), 429, "Too Many Requests",
				"too_many_attempts");
		assertProblem(join(game.pin(), bo.joinId(), "Bo"), 429, "Too Many Requests", "too_many_attempts");
		subscribed(bo.token()).state();
		assertThat(create(quiz(1)).statusCode()).isEqualTo(201);

		clock.advance(Duration.ofMinutes(1));
		assertThat(join(game.pin(), bo.joinId(), "Bo").statusCode()).isEqualTo(201);
	}

	@Test
	void anAbandonedGameIsRemovedAndItsPlayersAreTold() throws Exception {
		OpenGame game = openGame();
		Joiner bo = joined(game, "Bo");
		LiveClient player = subscribed(bo.token());
		player.state();

		// The background ticker sees the new time by itself.
		clock.advance(Duration.ofMinutes(30));

		player.assertRefused("game_not_found");
		assertThat(store.findByPin(game.pin())).isEmpty();
		assertProblem(join(game.pin(), bo.joinId(), "Bo"), 404, "Not Found", "game_not_found");
		LiveClient host = open();
		host.sendConnect(game.host());
		host.assertRefused("game_not_found");
	}
}
