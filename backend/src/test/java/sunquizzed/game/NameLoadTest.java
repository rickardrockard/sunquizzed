package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.json.JsonMapper;

/** A full game that names the 54 countries of Africa. */
class NameLoadTest {

	@Test
	void theStatesOfTwoHundredPlayersWithFiftyFourMarks() {
		var clock = new MutableClock();
		QuestionTypes types = TestQuestionTypes.create();
		var recorder = new Recorder();
		var games = new GameService(new InMemoryGameStore(), recorder, new PinThrottle(clock), clock, types,
				finished -> { });
		var design = types.asks().expanded(Games.json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map",
				  "view":{"west":-20,"south":-36,"east":53,"north":38},"layers":["borders","names"],
				  "set":{"what":"countries","of":"africa","islands":true}}]}]],
				 "asks":[{"id":"k1","do":"name","blocks":["m"]}]}"""));
		var marks = design.at("/rows/0/0/blocks/0/marks").valueStream().map(mark -> mark.path("area").asString())
				.toList();
		assertThat(marks).hasSize(54);
		var question = new QuizCopy.Question(null, Timing.LIMIT, 600, 0, 1, null, design);
		Game game = games.create(new QuizCopy(UUID.randomUUID(), 1, "Names", QuizCopy.Playback.HOST, List.of(question)));
		List<String> players = IntStream.range(0, 200)
				.mapToObj(i -> games.join(game.pin, UUID.randomUUID(), "p" + i, "a" + i))
				.toList();
		games.connect("host", game.host.token);
		IntStream.range(0, 200).forEach(i -> games.connect("s" + i, players.get(i)));
		String answer = "{\"k1\":{%s}}".formatted(marks.stream()
				.map(mark -> "\"%s\":\"%s\"".formatted(mark, mark))
				.collect(Collectors.joining(",")));
		var json = JsonMapper.builder().build();

		recorder.states.clear();
		long opening = System.nanoTime();
		games.advance(game.pin, game.host.token, game.phase, 0);
		int openBytes = recorder.states.stream()
				.mapToInt(sent -> json.writeValueAsString(sent.state()).getBytes(StandardCharsets.UTF_8).length)
				.sum();
		int states = recorder.states.size();
		Duration opened = Duration.ofNanos(System.nanoTime() - opening);

		IntStream.range(0, 199).parallel().forEach(i -> games.answer(game.pin, players.get(i), 1, Games.json(answer)));
		recorder.states.clear();
		long closing = System.nanoTime();
		games.answer(game.pin, players.get(199), 1, Games.json(answer));
		Duration closed = Duration.ofNanos(System.nanoTime() - closing);
		int closedBytes = recorder.states.stream()
				.mapToInt(sent -> json.writeValueAsString(sent.state()).getBytes(StandardCharsets.UTF_8).length)
				.sum();

		System.out.println("54 marks, 200 players: open %d states, %d bytes, %d ms; closed %d states, %d bytes, %d ms"
				.formatted(states, openBytes, opened.toMillis(), recorder.states.size(), closedBytes,
						closed.toMillis()));
		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
		assertThat(closed).isLessThan(Duration.ofSeconds(1));
	}
}
