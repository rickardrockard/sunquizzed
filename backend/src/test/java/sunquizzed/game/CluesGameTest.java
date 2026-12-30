package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;

/** Clues: what comes later, when, and what an answer at each step gives. */
class CluesGameTest {

	private static final String DESIGN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"c1","block":"text","text":"Sheep."},
			  {"id":"c2","block":"text","text":"Wellington.","step":2},
			  {"id":"c3","block":"media","file":"secret.jpg","width":1234,"height":5678,"step":3},
			  {"id":"f","block":"field"}]}]],
			 "stepPoints":[600,200],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["New Zealand"]}}]}""";

	private static final String RIGHT = "{\"k1\":\"New Zealand\"}";

	private final MutableClock clock = new MutableClock();
	private final QuestionTypes types = TestQuestionTypes.create();
	private final GameService games = new GameService(new InMemoryGameStore(), new Recorder(),
			new PinThrottle(clock), clock, types, finished -> { });

	private Game game;

	private Player started(Timing timing, String design, String... others) {
		var question = new QuizCopy.Question(null, timing, 10, 0, 1000, null, Games.json(design));
		game = games.create(new QuizCopy(UUID.randomUUID(), 1, "Clues", QuizCopy.Playback.HOST, List.of(question)));
		// Connected, so that they are waited for however long it takes.
		games.connect("host", game.host.token);
		Player anna = join("Anna");
		for (String other : others) {
			join(other);
		}
		games.advance(game.pin, game.host.token, game.phase, 0);
		return anna;
	}

	private Player join(String nickname) {
		Player player = games.join(game.pin, UUID.randomUUID(), nickname, "a", null);
		games.connect(nickname, player.token);
		return player;
	}

	private Player player(String nickname) {
		return game.players.values().stream().filter(p -> p.nickname.equals(nickname)).findFirst().orElseThrow();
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

	private void press(Integer step) {
		games.advance(game.pin, game.host.token, GameState.Phase.QUESTION_OPEN, 1, step);
	}

	private void answer(Player player, String answer) {
		games.answer(game.pin, player.token, 1, Games.json(answer));
	}

	private void later(int millis) {
		clock.advance(Duration.ofMillis(millis));
		games.tick();
	}

	private static void assertRefused(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOf(ApiException.class)
				.extracting(failure -> ((ApiException) failure).code())
				.isEqualTo(code);
	}

	@Test
	void eachStepHasItsTimeAndItsPointsAndNothingOfWhatComesIsTold() {
		Player anna = started(Timing.LIMIT, DESIGN, "Bo", "Cleo", "Dag");

		for (Participant participant : List.of(anna, game.host)) {
			JsonNode open = view(participant);
			assertThat(open.toString()).doesNotContain("Wellington", "secret", "1234", "5678", "\"right\"");
			assertThat(open.at("/question/design/rows/0/0/blocks/2"))
					.isEqualTo(Games.json("{\"id\":\"c3\",\"block\":\"media\",\"step\":3,\"hidden\":true}"));
			assertThat(open.at("/question/step").asInt()).isEqualTo(1);
			assertThat(open.at("/question/stepCount").asInt()).isEqualTo(3);
			assertThat(open.at("/question/maxPoints").asInt()).isEqualTo(1000);
		}
		answer(anna, RIGHT);

		later(11_000);

		JsonNode second = view(player("Bo"));
		assertThat(second.toString()).contains("Wellington").doesNotContain("secret", "1234");
		assertThat(second.at("/question/step").asInt()).isEqualTo(2);
		assertThat(second.at("/question/maxPoints").asInt()).isEqualTo(600);
		assertThat(second.at("/question/timeLeftMillis").asInt()).isEqualTo(10_000);
		answer(player("Bo"), RIGHT);
		assertRefused(() -> answer(player("Bo"), "{\"k1\":\"Fiji\"}"), ErrorCode.ALREADY_ANSWERED);

		// After the time of the second step, and before the game has looked at the clock.
		clock.advance(Duration.ofSeconds(11));
		answer(player("Cleo"), RIGHT);
		assertThat(view(player("Dag")).toString()).contains("secret.jpg");

		later(11_000);

		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
		assertThat(view(anna).at("/result/points").asInt()).isEqualTo(1000);
		assertThat(view(player("Bo")).at("/result/points").asInt()).isEqualTo(600);
		assertThat(view(player("Cleo")).at("/result/points").asInt()).isEqualTo(200);
		assertThat(view(player("Dag")).at("/result/points").asInt()).isZero();
		// What each could have had where they answered, and without an answer what is shown.
		assertThat(List.of("Anna", "Bo", "Cleo", "Dag").stream()
				.map(nickname -> view(player(nickname)).at("/result/maxPoints").asInt()))
				.containsExactly(1000, 600, 200, 200);
	}

	@Test
	void aTrialHasTheSameStepsAndTellsAsLittle() {
		var question = new QuizCopy.Question(null, Timing.LIMIT, 10, 0, 1000, null, Games.json(DESIGN));
		var trial = games.createTrial(new QuizCopy(UUID.randomUUID(), 1, "Clues", QuizCopy.Playback.HOST,
				List.of(question)), UUID.randomUUID(), "Anna");
		game = trial.game();
		games.advance(game.pin, game.host.token, game.phase, 0);

		assertThat(view(trial.player()).toString()).doesNotContain("Wellington", "secret");
		press(1);
		answer(trial.player(), RIGHT);

		assertThat(view(trial.player()).at("/result/points").asInt()).isEqualTo(600);
	}

	@Test
	void aSetIsNamedWithCluesInTheLayersOfItsMap() {
		var design = types.asks().expanded(Games.json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map","view":{"west":-90,"south":-60,"east":-30,"north":15},
				  "layers":["borders","water","names"],"layerSteps":{"water":2},
				  "set":{"what":"countries","of":"south-america"}}]}]],
				 "stepPoints":[40],
				 "asks":[{"id":"k1","do":"name","blocks":["m"]}]}"""));
		Player anna = started(Timing.LIMIT, design.toString(), "Bo");

		JsonNode first = view(anna);
		assertThat(first.at("/question/design/rows/0/0/blocks/0/layers")).isEqualTo(Games.json("[\"borders\"]"));
		assertThat(first.at("/question/design/rows/0/0/blocks/0/marks").size()).isGreaterThan(10);
		assertThat(first.at("/question/stepCount").asInt()).isEqualTo(2);
		games.draft(game.pin, anna.token, 1, Games.json("{\"k1\":{\"BR\":\"BR\"}}"));
		press(1);
		// The names would tell the answer, at any step.
		assertThat(view(anna).at("/question/design/rows/0/0/blocks/0/layers"))
				.isEqualTo(Games.json("[\"borders\",\"water\"]"));
		answer(player("Bo"), "{\"k1\":{\"BR\":\"BR\",\"PE\":\"CL\"}}");
		press(2);

		// A right part gives the points of the step, and a draft those of the last.
		assertThat(view(anna).at("/result/points").asInt()).isEqualTo(40);
		assertThat(view(player("Bo")).at("/result/points").asInt()).isEqualTo(40);
		assertThat(view(player("Bo")).at("/result/wrong").asInt()).isEqualTo(1);
		assertThat(view(anna).at("/result/maxPoints").asInt()).isEqualTo(40);
		assertThat(view(player("Bo")).at("/result/maxPoints").asInt()).isEqualTo(40);
		// By mark, without those that were not named.
		assertThat(view(player("Bo")).at("/result/shares"))
				.isEqualTo(Games.json("{\"k1\":{\"BR\":1.0,\"PE\":0.0}}"));
	}

	@Test
	void readingIsSkippedWhereOnlyWhatIsAnsweredWithAndLaterCluesAreThere() {
		assertThat(types.asks().hidesAll(Games.json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"c","block":"text","text":"Clue.","step":2},
				  {"id":"f","block":"field"}]}]],
				 "stepPoints":[1],"asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["x"]}}]}"""))).isTrue();
		assertThat(types.asks().hidesAll(Games.json(DESIGN))).isFalse();
	}

	@Test
	void theHostBringsTheNextStepAndAPressThatArrivesTwiceMovesOne() {
		Player anna = started(Timing.NONE, DESIGN, "Bo");

		later(3_600_000);
		assertThat(view(anna).at("/question/step").asInt()).isEqualTo(1);
		assertThatThrownBy(() -> press(null)).isInstanceOf(ValidationFailedException.class);
		press(1);
		assertRefused(() -> press(1), ErrorCode.GAME_MOVED_ON);
		assertThat(view(anna).at("/question/step").asInt()).isEqualTo(2);
		press(2);
		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_OPEN);
		press(3);
		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
	}

	@Test
	void allHavingAnsweredClosesAtOnce() {
		Player anna = started(Timing.LIMIT, DESIGN);
		press(1);

		answer(anna, RIGHT);

		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
		assertThat(view(anna).at("/result/points").asInt()).isEqualTo(600);
		// What did not come is seen now.
		assertThat(view(anna).toString()).contains("secret.jpg");
	}

	@Test
	void aDraftHasTheLastStep() {
		Player anna = started(Timing.LIMIT, """
				{"rows":[[{"id":"a1","blocks":[{"id":"q","block":"text","text":"Two."},
				  {"id":"c","block":"text","text":"Clue.","step":2},
				  {"id":"f","block":"field"},{"id":"g","block":"field"}]}]],
				 "stepPoints":[100],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}},
				   {"id":"k2","do":"type","blocks":["g"],"right":{"texts":["Bergen"]}}]}""");
		games.draft(game.pin, anna.token, 1, Games.json("{\"k1\":\"Oslo\"}"));

		later(11_000);
		later(11_000);

		assertThat(view(anna).at("/result/points").asInt()).isEqualTo(100);
	}
}
