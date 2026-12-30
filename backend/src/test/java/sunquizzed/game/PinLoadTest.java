package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;

/** A full game with pins: the last one closes the question, under the game's lock. */
class PinLoadTest {

	@Test
	void twoHundredPinsCloseTheQuestionAtOnce() {
		var clock = new MutableClock();
		QuestionTypes types = TestQuestionTypes.create();
		var games = new GameService(new InMemoryGameStore(), new Recorder(), new PinThrottle(clock), clock, types,
				finished -> { });
		// Russia: among the largest outlines.
		var design = Games.json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map",
				  "view":{"west":-180,"south":-60,"east":180,"north":80},"layers":["borders"]}]}]],
				 "asks":[{"id":"k1","do":"pin","blocks":["m"],"right":{"area":"RU"}}]}""");
		var question = new QuizCopy.Question(null, Timing.SPEED, 20, 0, 1000, null, design);
		Game game = games.create(new QuizCopy(UUID.randomUUID(), 1, "Pins", QuizCopy.Playback.HOST, List.of(question)));
		List<String> players = IntStream.range(0, 200)
				.mapToObj(i -> games.join(game.pin, UUID.randomUUID(), "p" + i, "a" + i))
				.toList();
		games.advance(game.pin, game.host.token, game.phase, 0);
		IntStream.range(0, 199)
				.parallel()
				.forEach(i -> games.answer(game.pin, players.get(i), 1,
						Games.json("{\"k1\":{\"lat\":60,\"lon\":%s}}".formatted(30 + i * 0.5))));

		long started = System.nanoTime();
		games.answer(game.pin, players.get(199), 1, Games.json("{\"k1\":{\"lat\":0,\"lon\":0}}"));
		Duration closing = Duration.ofNanos(System.nanoTime() - started);
		System.out.println("Closing with 200 pins: " + closing.toMillis() + " ms");

		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
		assertThat(closing).isLessThan(Duration.ofMillis(500));
	}
}
