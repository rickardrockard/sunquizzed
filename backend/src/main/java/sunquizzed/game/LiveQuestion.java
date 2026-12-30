package sunquizzed.game;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import sunquizzed.error.FieldError;
import sunquizzed.questiontype.Answer;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.questiontype.Verdict;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;

/**
 * A question as it is played. Nothing here is changed once it is made. Players see the design only
 * as {@link GameViews} gives it; what is right in it is secret until the question has closed. The
 * {@code timeLimit} counts for nothing with {@link Timing#NONE}.
 */
record LiveQuestion(Timing timing, Duration timeLimit, Duration readingTime, int maxPoints, JsonNode design) {

	static LiveQuestion of(QuizCopy.Question question) {
		return new LiveQuestion(question.timing(), Duration.ofSeconds(question.timeLimitSeconds()),
				Duration.ofSeconds(question.readingTimeSeconds()), question.maxPoints(), question.design());
	}

	/** Whether the options are first left out: not where that would leave nothing to read. */
	boolean isRead(QuestionTypes types) {
		return timing != Timing.NONE && !readingTime.isZero() && !types.asks().hidesAll(design);
	}

	JsonNode checkAnswer(QuestionTypes types, JsonNode sent, List<FieldError> errors) {
		return types.asks().checkAnswer(design, sent, errors);
	}

	/** Whether it has several parts (ADR 0029). */
	boolean several(QuestionTypes types) {
		return types.asks().parts(design) > 1;
	}

	/** Whether two checked answers are the same, so that one is a retry of the other. */
	boolean same(QuestionTypes types, Player.Submitted stored, JsonNode value) {
		return types.asks().same(design, stored.value(), value);
	}

	/** @param rulings the host's, by the keys of {@link #keys} */
	List<Verdict> judge(QuestionTypes types, List<Answer> answers, Map<String, Boolean> rulings) {
		return types.asks().judge(design, answers, rulings);
	}

	/** At how many steps it comes: more than 1 only with clues (ADR 0029). */
	int steps(QuestionTypes types) {
		return types.asks().steps(design);
	}

	/**
	 * The time of a step: a clue's holds its parts of sound and video too. Those of the first are
	 * partly played while the question is read.
	 */
	Duration timeLimit(QuestionTypes types, int step) {
		if (steps(types) == 1) {
			return timeLimit;
		}
		Duration parts = Duration.ofSeconds(types.asks().partsSeconds(design, step));
		if (step == 1 && isRead(types)) {
			parts = parts.minus(readingTime);
		}
		return parts.isNegative() ? timeLimit : timeLimit.plus(parts);
	}

	/** What a right part, or a right answer, gives at a step. */
	int maxPoints(int step) {
		return step > 1 ? design.path("stepPoints").path(step - 2).asInt() : maxPoints;
	}

	/** The points for an answer that has been judged, which arrived at {@code step}. */
	int points(QuestionTypes types, Verdict verdict, Duration elapsed, int step) {
		return verdict.tally() != null ? types.points(maxPoints(step), verdict.tally(), design.path("minus"))
				: types.points(maxPoints(step), verdict.share(), timing, elapsed, timeLimit, 0);
	}

	boolean ruledByHost(QuestionTypes types) {
		return types.asks().ruledByHost(design);
	}

	/**
	 * What the host rules on the answer by, or null if the host does not. An answer can have several
	 * such keys, which {@link #keys} takes apart.
	 */
	String key(QuestionTypes types, JsonNode answer) {
		List<String> keys = types.asks().keys(design, answer);
		// A typed text holds no line break.
		return keys.isEmpty() ? null : String.join("\n", keys);
	}

	static Stream<String> keys(String key) {
		return key == null ? Stream.empty() : Stream.of(key.split("\n"));
	}

	/** Null if such answers are not counted. */
	Map<String, ?> counts(QuestionTypes types, List<JsonNode> answers) {
		return types.asks().counts(design, answers);
	}

	/** The files that it shows. */
	List<String> files(QuestionTypes types) {
		return List.copyOf(types.asks().files(design).values());
	}
}
