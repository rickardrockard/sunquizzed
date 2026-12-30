package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;

/** Placing on a scale, as the state has it. */
class ScaleGameTest {

	/** The things stand in the right order in the design and in the ask, and their ids do not. */
	private static final String DESIGN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"scale","min":1900,"max":2000},
			  {"id":"t3","block":"text","text":"Moon"},{"id":"t1","block":"text","text":"Wall"},
			  {"id":"t2","block":"text","text":"Euro"}]}]],
			 "asks":[{"id":"k1","do":"place","blocks":["t3","t1","t2"],"on":"s","rule":"order",
			   "right":{"values":{"t3":1969,"t1":1989,"t2":1999}}}]}""";

	private final MutableClock clock = new MutableClock();
	private final QuestionTypes types = TestQuestionTypes.create();
	private final GameService games = new GameService(new InMemoryGameStore(), new Recorder(),
			new PinThrottle(clock), clock, types, finished -> { });

	private JsonNode view(Game game, Participant participant) {
		game.lock.lock();
		try {
			return Games.json(Games.JSON.writeValueAsString(new GameViews(game, types, clock.instant()).of(participant)));
		}
		finally {
			game.lock.unlock();
		}
	}

	private static List<String> blocks(JsonNode state) {
		return state.at("/question/design/rows/0/0/blocks")
				.valueStream()
				.map(block -> block.path("id").asString())
				.toList();
	}

	@Test
	void whatThePlayerIsToldOfTheOwnAnswerHasNoOrderEither() {
		var question = new QuizCopy.Question(null, Timing.LIMIT, 20, 0, 100, null, Games.json(DESIGN));
		Game game = games.create(new QuizCopy(UUID.randomUUID(), 1, "Scale", QuizCopy.Playback.HOST,
				List.of(question)));
		Player anna = games.join(game.pin, UUID.randomUUID(), "Anna", "a", null);
		games.join(game.pin, UUID.randomUUID(), "Bo", "a", null);
		games.advance(game.pin, game.host.token, game.phase, 0);
		String sent = "{\"k1\":{\"t3\":1999,\"t2\":1960,\"t1\":1950}}";
		String byId = "{\"t1\":1950,\"t2\":1960,\"t3\":1999}";

		assertThatThrownBy(() -> games.answer(game.pin, anna.token, 1,
				Games.json("{\"k1\":{\"t3\":1,\"t2\":1,\"t1\":1}}")))
				.isInstanceOfSatisfying(ValidationFailedException.class,
						failure -> assertThat(failure.errors()).extracting(FieldError::pointer)
								.containsExactly("/answer/k1/t1", "/answer/k1/t2", "/answer/k1/t3"));
		games.draft(game.pin, anna.token, 1, Games.json(sent));
		assertThat(view(game, anna).path("draft").toString()).contains(byId);
		games.answer(game.pin, anna.token, 1, Games.json(sent));
		assertThat(view(game, anna).path("answer").toString()).contains(byId);
	}

	@Test
	void theStateTellsNoOrderUntilTheQuestionIsClosedAndThenTheResult() {
		var question = new QuizCopy.Question(null, Timing.LIMIT, 20, 0, 100, null, Games.json(DESIGN));
		Game game = games.create(new QuizCopy(UUID.randomUUID(), 1, "Scale", QuizCopy.Playback.HOST,
				List.of(question)));
		Player anna = games.join(game.pin, UUID.randomUUID(), "Anna", "a", null);
		games.advance(game.pin, game.host.token, game.phase, 0);

		for (Participant participant : List.of(anna, game.host)) {
			JsonNode open = view(game, participant);
			assertThat(blocks(open)).containsExactly("s", "t1", "t2", "t3");
			assertThat(open.at("/question/design/asks/0/blocks")).isEqualTo(Games.json("[\"t1\",\"t2\",\"t3\"]"));
			assertThat(open.toString()).doesNotContain("\"right\"", "1969", "solution");
		}

		// Moon after the others: it alone must be moved.
		games.answer(game.pin, anna.token, 1, Games.json("{\"k1\":{\"t3\":1999,\"t1\":1950,\"t2\":1960}}"));

		JsonNode closed = view(game, anna);
		assertThat(blocks(closed)).containsExactly("s", "t3", "t1", "t2");
		assertThat(closed.path("result"))
				.isEqualTo(Games.json("{\"share\":0.6666666666666666,\"points\":200,\"right\":2,\"wrong\":1,\"missed\":0,"
						+ "\"shares\":{\"k1\":{\"t3\":0.0,\"t1\":1.0,\"t2\":1.0}},\"maxPoints\":100}"));
		assertThat(view(game, game.host).at("/answers/given/k1/0/nickname").asString()).isEqualTo("Anna");
		// Only the player's own.
		assertThat(view(game, game.host).toString()).doesNotContain("shares");
	}
}
