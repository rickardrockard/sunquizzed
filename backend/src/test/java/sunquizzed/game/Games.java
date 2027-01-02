package sunquizzed.game;

import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Quizzes to play in unit tests. */
final class Games {

	static final JsonMapper JSON = JsonMapper.builder().build();

	private Games() {
	}

	static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	/**
	 * Questions of 20 seconds and 1000 points, where "a" of "a", "b" and "c" is correct: several may be
	 * picked, and the ask is "k1".
	 */
	static QuizCopy quiz(int questions) {
		return quiz(questions, 0);
	}

	/** As {@link #quiz(int)}, with a time to read each question. */
	static QuizCopy quiz(int questions, int readingTimeSeconds) {
		var question = question(readingTimeSeconds, "[\"a\"]");
		return new QuizCopy(UUID.randomUUID(), 1, "Huvudstäder", QuizCopy.Playback.HOST, IntStream.range(0, questions).mapToObj(i -> question).toList());
	}

	/**
	 * As {@link #quiz(int)}, with an info page after so many questions for each number that is given.
	 * Their texts are "Page 1", "Page 2" and so on.
	 */
	static QuizCopy paged(int questions, int... after) {
		return withPages(quiz(questions), after);
	}

	static QuizCopy withPages(QuizCopy quiz, int... after) {
		var pages = IntStream.range(0, after.length)
				.mapToObj(i -> new QuizCopy.Page(after[i], json("""
						{"rows":[[{"id":"a1","blocks":[{"id":"t","block":"text","text":"Page %d"}]}]],"asks":[]}"""
						.formatted(i + 1))))
				.toList();
		return new QuizCopy(quiz.quizId(), quiz.version(), quiz.title(), quiz.playback(), quiz.questions(), pages);
	}

	/** Two questions, of which the second cannot be judged, as no API would store it. */
	static QuizCopy quizThatBreaks() {
		return new QuizCopy(UUID.randomUUID(), 1, "Huvudstäder", QuizCopy.Playback.HOST,
				List.of(question(0, "[\"a\"]"), question(0, "[{}]")));
	}

	static QuizCopy.Question question(int readingTimeSeconds, String right) {
		return question(Timing.SPEED, readingTimeSeconds, right);
	}

	/** One question for each timing, in this order. */
	static QuizCopy quiz(Timing... timings) {
		return new QuizCopy(UUID.randomUUID(), 1, "Huvudstäder", QuizCopy.Playback.HOST,
				Stream.of(timings).map(timing -> question(timing, 0, "[\"a\"]")).toList());
	}

	static QuizCopy.Question question(Timing timing, int readingTimeSeconds, String right) {
		return new QuizCopy.Question(timing, 20, readingTimeSeconds, 1000, json("""
				{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"Capitals?"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"Oslo"},{"id":"b","block":"text","text":"Bergen"},
				    {"id":"c","block":"text","text":"Moss"}]}]],
				 "asks":[{"id":"k1","do":"click","blocks":["a","b","c"],"pick":"many","right":%s}]}""".formatted(right)));
	}

	/** A question of 20 seconds and 1000 points to type "Oslo" in, or what the host accepts: ask "k1". */
	static QuizCopy.Question typed(Timing timing) {
		return new QuizCopy.Question(timing, 20, 0, 1000, json("""
				{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"Capital?"}]}],
				  [{"id":"x2","blocks":[{"id":"f","block":"field"}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]}"""));
	}
}
