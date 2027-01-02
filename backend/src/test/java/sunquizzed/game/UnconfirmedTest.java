package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;

/** What is chosen but not sent counts when the question closes (ADR 0038). */
class UnconfirmedTest {

	private static final String PICK = """
			{"rows":[[{"id":"a1","blocks":[{"id":"q","block":"text","text":"Which?"},{"id":"a","block":"text","text":"Oslo"},
			  {"id":"b","block":"text","text":"Bergen"}]}]],
			 "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"one","right":["a"]}]}""";

	private static final String FIELD = """
			{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"}]}]],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]}""";

	private static final String RIGHT = "{\"k1\":[\"a\"]}";
	private static final String WRONG = "{\"k1\":[\"b\"]}";

	private final MutableClock clock = new MutableClock();
	private final QuestionTypes types = TestQuestionTypes.create();
	private final GameService games = new GameService(new InMemoryGameStore(), new Recorder(), new PinThrottle(clock),
			clock, types, finished -> { });
	private Game game;

	private Game started(Timing timing, String... designs) {
		var questions = List.of(designs)
				.stream()
				.map(design -> new QuizCopy.Question(timing, 20, 0, 1000, types.asks().expanded(Games.json(design))))
				.toList();
		game = games.create(new QuizCopy(UUID.randomUUID(), 1, "Unconfirmed", QuizCopy.Playback.HOST, questions));
		return game;
	}

	/** Connected, so that the question waits for the player. */
	private Player join(String nickname) {
		Player player = games.join(game.pin, UUID.randomUUID(), nickname, nickname, null);
		games.connect(nickname, player.token);
		return player;
	}

	private void open() {
		games.advance(game.pin, game.host.token, game.phase, game.questionNumber);
	}

	private void draft(Player player, String answer) {
		games.draft(game.pin, player.token, game.questionNumber, Games.json(answer));
	}

	private void answer(Player player, String answer) {
		games.answer(game.pin, player.token, game.questionNumber, Games.json(answer));
	}

	private void later(double seconds) {
		clock.advance(Duration.ofMillis(Math.round(seconds * 1000)));
		games.tick();
	}

	private JsonNode view(Participant participant) {
		game.lock.lock();
		try {
			return Games.json(Games.JSON.writeValueAsString(new GameViews(game, types, clock.instant()).of(participant)));
		}
		finally {
			game.lock.unlock();
		}
	}

	private static void assertRefused(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOf(ApiException.class)
				.extracting(failure -> ((ApiException) failure).code())
				.isEqualTo(code);
	}

	@ParameterizedTest(name = "{0}")
	@CsvSource(delimiter = '|', textBlock = """
			pick one    | {"rows":[[{"id":"a1","blocks":[{"id":"a","block":"text","text":"A"},{"id":"b","block":"text","text":"B"}]}]],"asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"one","right":["a"]}]} | {"k1":["a"]}
			pick many   | {"rows":[[{"id":"a1","blocks":[{"id":"a","block":"text","text":"A"},{"id":"b","block":"text","text":"B"}]}]],"asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"many","right":["a","b"]}]} | {"k1":["a","b"]}
			typed text  | {"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"}]}]],"asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]} | {"k1":"Oslo"}
			number      | {"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field","number":true}]}]],"asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"value":7,"full":0,"none":0}}]} | {"k1":7}
			from a list | {"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field","list":["Oslo","Bergen"]}]}]],"asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"items":["Oslo"]}}]} | {"k1":"Oslo"}
			pin         | {"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map","view":{"west":-25,"south":34,"east":45,"north":71},"layers":[]}]}]],"asks":[{"id":"k1","do":"pin","blocks":["m"],"right":{"lat":60,"lon":18,"name":"X","full":50,"none":100}}]} | {"k1":{"lat":60.0,"lon":18.0}}
			name        | {"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map","view":{"west":-25,"south":34,"east":45,"north":71},"layers":[],"marks":[{"area":"ML"}]}]}]],"asks":[{"id":"k1","do":"name","blocks":["m"]}]} | {"k1":{"ML":"ML"}}
			place       | {"rows":[[{"id":"a1","blocks":[{"id":"x","block":"text","text":"Moon"},{"id":"s","block":"scale","min":1900,"max":2000}]}]],"asks":[{"id":"k1","do":"place","blocks":["x"],"on":"s","rule":"near","right":{"values":{"x":1969},"full":0,"none":20}}]} | {"k1":{"x":1969}}
			drag        | {"rows":[[{"id":"a1","blocks":[{"id":"x","block":"text","text":"X"},{"id":"y","block":"text","text":"Y"}]},{"id":"a2","blocks":[{"id":"t","block":"text","text":"T"},{"id":"u","block":"text","text":"U"}]}]],"asks":[{"id":"k1","do":"drag","blocks":["x","y"],"to":["t","u"],"right":{"x":"t","y":"u"}}]} | {"k1":{"x":"t","y":"u"}}
			""")
	void whatIsFilledInIsTheAnswerWhenTimeRunsOut(String kind, String design, String filled) {
		started(Timing.LIMIT, design);
		Player anna = join("Anna");
		open();

		draft(anna, filled);

		assertThat(view(anna).path("draft")).isEqualTo(Games.json(filled));
		assertThat(view(anna).has("fromDraft")).isFalse();
		assertThat(view(game.host).toString()).doesNotContain("\"draft\"", "fromDraft");
		assertThat(view(game.host).at("/answers/received").asInt()).isZero();

		later(21);

		var closed = view(anna);
		assertThat(closed.path("state").asString()).isEqualTo("QUESTION_CLOSED");
		assertThat(closed.path("answer")).isEqualTo(Games.json(filled));
		assertThat(closed.path("fromDraft").asBoolean()).isTrue();
		assertThat(closed.has("draft")).isFalse();
		assertThat(closed.at("/result/share").asDouble()).isEqualTo(1);
		assertThat(closed.at("/result/points").asInt()).isPositive();
		assertThat(view(game.host).toString()).doesNotContain("fromDraft");
		assertRefused(() -> draft(anna, filled), ErrorCode.ALREADY_ANSWERED);
		// As a retry of one that was sent, for a press that came late.
		answer(anna, filled);
	}

	@ParameterizedTest(name = "chosen at 1 s, {0}")
	@CsvSource({ "time runs out, 500", "the host closes at 10 s, 750", "the others have answered at 4 s, 900",
			"the only other one is removed at 6 s, 850" })
	void aDraftIsAsFastAsTheClosing(String how, int points) {
		started(Timing.SPEED, PICK);
		Player anna = join("Anna");
		Player bo = join("Bo");
		Player cleo = join("Cleo");
		// Anna's phone sleeps, so nobody waits for it, except where the time or the host closes.
		games.disconnected("Anna");
		later(GameService.PLAYER_GRACE.toSeconds());
		assertThat(anna.connected).isFalse();
		open();
		later(1);
		draft(anna, RIGHT);

		switch (how) {
			case "time runs out" -> later(20);
			case "the host closes at 10 s" -> {
				later(9);
				games.advance(game.pin, game.host.token, game.phase, 1);
			}
			case "the others have answered at 4 s" -> {
				later(3);
				answer(bo, RIGHT);
				answer(cleo, RIGHT);
			}
			default -> {
				// The one who is still waited for leaves.
				answer(cleo, RIGHT);
				later(5);
				games.removePlayer(game.pin, game.host.token, bo.id);
			}
		}

		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
		assertThat(view(anna).at("/result/points").asInt()).isEqualTo(points);
	}

	@Test
	void confirmingGivesMoreThanLeavingItAndAnEmptiedDraftGivesNothing() {
		started(Timing.SPEED, PICK);
		Player anna = join("Anna");
		Player bo = join("Bo");
		Player cleo = join("Cleo");
		open();
		later(1);
		draft(anna, RIGHT);
		draft(bo, RIGHT);
		answer(bo, RIGHT);
		// Changed, and then all unchosen again.
		draft(cleo, RIGHT);
		draft(cleo, "{}");

		later(20);

		assertThat(view(bo).at("/result/points").asInt()).isEqualTo(975);
		assertThat(view(bo).has("fromDraft")).isFalse();
		assertThat(view(anna).at("/result/points").asInt()).isEqualTo(500);
		assertThat(view(cleo).at("/result/points").asInt()).isZero();
		assertThat(view(cleo).has("answer")).isFalse();
		assertThat(view(cleo).has("fromDraft")).isFalse();
		assertRefused(() -> draft(cleo, RIGHT), ErrorCode.QUESTION_CLOSED);
		assertRefused(() -> draft(bo, RIGHT), ErrorCode.ALREADY_ANSWERED);
	}

	@Test
	void theLastChangeCountsAndNeitherEndsTheQuestionNorIsToldToAnyoneElse() {
		started(Timing.LIMIT, PICK);
		Player anna = join("Anna");
		open();
		long revision = game.revision;

		draft(anna, RIGHT);
		draft(anna, WRONG);

		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_OPEN);
		assertThat(game.revision).isEqualTo(revision);
		games.advance(game.pin, game.host.token, game.phase, 1);
		assertThat(view(anna).path("answer")).isEqualTo(Games.json(WRONG));
		assertThat(view(anna).at("/result/points").asInt()).isZero();
		assertRefused(() -> answer(anna, RIGHT), ErrorCode.ALREADY_ANSWERED);
	}

	@Test
	void aDraftIsCheckedAndAnEmptyAnswerIsStillRefused() {
		started(Timing.LIMIT, PICK);
		Player anna = join("Anna");
		assertRefused(() -> games.draft(game.pin, anna.token, 0, Games.json(RIGHT)), ErrorCode.QUESTION_CLOSED);
		open();

		for (String bad : List.of("{\"k1\":[\"a\",\"b\"]}", "{\"k1\":[\"z\"]}", "{\"k2\":[\"a\"]}")) {
			assertThatThrownBy(() -> draft(anna, bad)).as(bad).isInstanceOf(ValidationFailedException.class);
		}
		assertThatThrownBy(() -> answer(anna, "{}"))
				.isInstanceOfSatisfying(ValidationFailedException.class,
						failure -> assertThat(failure.errors()).extracting(error -> error.pointer())
								.containsExactly("/answer/k1"));
		assertRefused(() -> games.draft(game.pin, anna.token, 2, Games.json(RIGHT)), ErrorCode.QUESTION_CLOSED);
		Player late = join("Late");
		assertRefused(() -> draft(late, RIGHT), ErrorCode.NOT_PLAYING);
		assertThat(anna.draft).isNull();
	}

	@Test
	void aTypedTextThatIsNotListedWaitsForTheHost() {
		started(Timing.LIMIT, FIELD);
		Player anna = join("Anna");
		open();
		draft(anna, "{\"k1\":\" Olso \"}");

		later(21);

		assertThat(view(game.host).at("/answers/groups").toString())
				.isEqualTo("[{\"ask\":\"k1\",\"key\":\"olso\",\"text\":\"Olso\",\"count\":1}]");
		assertThat(view(anna).has("result")).isFalse();
		assertThat(view(anna).path("fromDraft").asBoolean()).isTrue();
		assertRefused(() -> games.advance(game.pin, game.host.token, game.phase, 1), ErrorCode.ANSWERS_WAITING);
		games.rule(game.pin, game.host.token, 1, List.of(new GameService.Ruling("k1", "olso", true)));
		assertThat(view(anna).at("/result/points").asInt()).isEqualTo(1000);
	}

	@Test
	void thatItWasADraftOutlastsARestartAndNotTheNextQuestion() {
		started(Timing.LIMIT, PICK, PICK);
		Player anna = join("Anna");
		open();
		draft(anna, RIGHT);
		later(21);
		games.advance(game.pin, game.host.token, game.phase, 1);
		assertThat(view(anna).path("fromDraft").asBoolean()).isTrue();

		var saved = Games.JSON.readValue(Games.JSON.writeValueAsString(SavedGame.of(game)), SavedGame.class);
		Game restored = saved.restore(clock.instant());
		var again = (Player) restored.everyone.getFirst();
		assertThat(new GameViews(restored, types, clock.instant()).of(again).fromDraft()).isTrue();

		games.advance(game.pin, game.host.token, game.phase, 1);
		assertThat(view(anna).has("fromDraft")).isFalse();
	}

	@Test
	void draftsRacingTheClosingEitherCountOrAreRefused() throws Exception {
		for (int round = 0; round < 20; round++) {
			started(Timing.LIMIT, PICK);
			List<Player> players = IntStream.range(0, 50).mapToObj(i -> join("p" + i)).toList();
			open();
			var start = new CountDownLatch(1);
			try (var threads = Executors.newFixedThreadPool(8)) {
				var sent = players.stream().map(player -> threads.submit(() -> {
					start.await();
					try {
						draft(player, RIGHT);
						return true;
					}
					catch (ApiException refused) {
						assertThat(refused.code()).isEqualTo(ErrorCode.QUESTION_CLOSED);
						return false;
					}
				})).toList();
				var closing = threads.submit(() -> {
					start.await();
					games.advance(game.pin, game.host.token, GameState.Phase.QUESTION_OPEN, 1);
					return null;
				});
				start.countDown();
				closing.get();
				for (int i = 0; i < players.size(); i++) {
					Player player = players.get(i);
					assertThat(player.answers.containsKey(1)).isEqualTo(sent.get(i).get());
					assertThat(player.points).isEqualTo(sent.get(i).get() ? 1000 : 0);
				}
			}
		}
	}
}
