package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;

/** Parts of a sound in a game: who gets the file, and how long each clue has. */
class SoundGameTest {

	private static final String DESIGN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"media","file":"song.m4a","kind":"sound",
			   "parts":[{"from":0,"to":10},{"from":61.25,"to":75,"step":2}]},
			  {"id":"f","block":"field"}]}]],
			 "stepPoints":[500],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["x"]}}]}""";

	private final MutableClock clock = new MutableClock();
	private final QuestionTypes types = TestQuestionTypes.create();
	private final GameService games = new GameService(new InMemoryGameStore(), new Recorder(),
			new PinThrottle(clock), clock, types, finished -> { });

	private Game game;
	private Player anna;

	private void started(QuizCopy.Playback playback, int readingSeconds) {
		var question = new QuizCopy.Question(null, Timing.LIMIT, 10, readingSeconds, 1000, null, Games.json(DESIGN));
		game = games.create(new QuizCopy(UUID.randomUUID(), 1, "Songs", playback, List.of(question)));
		games.connect("host", game.host.token);
		anna = games.join(game.pin, UUID.randomUUID(), "Anna", "a", null);
		games.connect("Anna", anna.token);
		games.advance(game.pin, game.host.token, game.phase, 0);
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

	private void later(int millis) {
		clock.advance(Duration.ofMillis(millis));
		games.tick();
	}

	@Test
	void onTheBigScreenPlayersGetTheFileOnlyOnceClosedAndNobodyTheTimesToCome() {
		started(QuizCopy.Playback.HOST, 3);

		for (Participant participant : List.of(anna, game.host)) {
			assertThat(view(participant).toString()).doesNotContain("61.25", "\"to\":75");
		}
		assertThat(view(anna).toString()).doesNotContain("song");
		assertThat(view(game.host).toString()).contains("song.m4a");
		later(3_000);
		assertThat(view(anna).toString()).doesNotContain("song", "61.25");
		games.advance(game.pin, game.host.token, GameState.Phase.QUESTION_OPEN, 1, 1);
		assertThat(view(anna).toString()).contains("61.25").doesNotContain("song");
		games.advance(game.pin, game.host.token, GameState.Phase.QUESTION_OPEN, 1, 2);

		assertThat(view(anna).at("/question/design/rows/0/0/blocks/0/file").asString()).isEqualTo("song.m4a");
	}

	@Test
	void onPhonesPlayersHaveTheFileFromTheStart() {
		started(QuizCopy.Playback.PLAYERS, 0);

		assertThat(view(anna).at("/question/design/rows/0/0/blocks/0/file").asString()).isEqualTo("song.m4a");
		assertThat(view(anna).toString()).doesNotContain("61.25");
	}

	@Test
	void eachClueHasTimeForItsPartsAndTheFirstLessTheReading() {
		started(QuizCopy.Playback.HOST, 3);
		// 10 s and 1 more, of which 3 are over when the options come.
		assertThat(view(anna).at("/question/timeLimitMillis").asInt()).isEqualTo(18_000);
		later(3_000);
		assertThat(view(anna).at("/question/timeLimitMillis").asInt()).isEqualTo(18_000);
		assertThat(view(anna).at("/question/timeLeftMillis").asInt()).isEqualTo(18_000);

		later(18_000);
		assertThat(game.step).isOne();
		later(1_000);

		// 13.75 s and 1 more, rounded up.
		assertThat(view(anna).at("/question/step").asInt()).isEqualTo(2);
		assertThat(view(anna).at("/question/timeLimitMillis").asInt()).isEqualTo(25_000);
		later(25_000);
		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_OPEN);
		later(1_000);
		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
	}

	@Test
	void withoutReadingTheFirstClueHasAllTheTimeOfItsPartsAndSoAfterARestart() {
		started(QuizCopy.Playback.HOST, 0);
		assertThat(view(anna).at("/question/timeLimitMillis").asInt()).isEqualTo(21_000);

		game.lock.lock();
		Game restored;
		try {
			restored = SavedGame.of(game).restore(clock.instant());
		}
		finally {
			game.lock.unlock();
		}
		assertThat(restored.questions.get(0).timeLimit(types, 1)).isEqualTo(Duration.ofSeconds(21));
		assertThat(restored.questions.get(0).timeLimit(types, 2)).isEqualTo(Duration.ofSeconds(25));
	}
}
