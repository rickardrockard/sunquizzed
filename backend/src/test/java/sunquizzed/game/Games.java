package sunquizzed.game;

import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import sunquizzed.questiontype.QuestionType;
import sunquizzed.questiontype.QuestionValues;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Quizzes to play in unit tests. */
final class Games {

	static final JsonMapper JSON = JsonMapper.builder().build();

	private static final QuestionType MULTIPLE = new QuestionType(UUID.randomUUID(), "Multiple choice",
			List.of(json("{\"block\":\"text\"}")), json("{\"block\":\"choice\",\"multiple\":true}"),
			json("{\"block\":\"choice-match\"}"));

	private Games() {
	}

	static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	/** Questions of 20 seconds and 1000 points, where "a" of "a", "b" and "c" is correct. */
	static QuizCopy quiz(int questions) {
		return quiz(questions, 0);
	}

	/** As {@link #quiz(int)}, with a time to read each question. */
	static QuizCopy quiz(int questions, int readingTimeSeconds) {
		var question = question(readingTimeSeconds, "{\"correct\":[\"a\"]}");
		return new QuizCopy(UUID.randomUUID(), 1, "Huvudstäder", QuizCopy.Playback.HOST, IntStream.range(0, questions).mapToObj(i -> question).toList());
	}

	/** Two questions, of which the second cannot be judged, as no API would store it. */
	static QuizCopy quizThatBreaks() {
		return new QuizCopy(UUID.randomUUID(), 1, "Huvudstäder", QuizCopy.Playback.HOST,
				List.of(question(0, "{\"correct\":[\"a\"]}"), question(0, "{\"correct\":[]}")));
	}

	static QuizCopy.Question question(int readingTimeSeconds, String scoring) {
		return question(Timing.SPEED, readingTimeSeconds, scoring);
	}

	/** One question for each timing, in this order. */
	static QuizCopy quiz(Timing... timings) {
		return new QuizCopy(UUID.randomUUID(), 1, "Huvudstäder", QuizCopy.Playback.HOST,
				Stream.of(timings).map(timing -> question(timing, 0, "{\"correct\":[\"a\"]}")).toList());
	}

	static QuizCopy.Question question(Timing timing, int readingTimeSeconds, String scoring) {
		return new QuizCopy.Question(MULTIPLE, timing, 20, readingTimeSeconds, 1000, new QuestionValues(
				List.of(json("{\"text\":\"Capitals?\"}")), json("""
						{"options":[{"id":"a","text":"Oslo"},{"id":"b","text":"Bergen"},{"id":"c","text":"Moss"}]}"""),
				json(scoring)));
	}
}
