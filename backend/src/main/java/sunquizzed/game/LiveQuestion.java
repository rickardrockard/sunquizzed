package sunquizzed.game;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;

import sunquizzed.error.FieldError;
import sunquizzed.questiontype.Answer;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.questiontype.Verdict;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * A question as it is played: each block of its type with the question's values merged in, or else
 * its design. Nothing here is changed once it is made. Players see {@code content} and
 * {@code input}, and the design only as {@link GameViews} gives it; {@code scoring} and what is
 * right in a design are secret until the question has closed. The {@code timeLimit} counts for
 * nothing with {@link Timing#NONE}.
 *
 * <p>With a design, {@code typeId}, {@code content}, {@code input} and {@code scoring} are null.
 */
record LiveQuestion(UUID typeId, Timing timing, Duration timeLimit, Duration readingTime, int maxPoints, List<JsonNode> content,
		JsonNode input, JsonNode scoring, JsonNode design) {

	static LiveQuestion of(QuizCopy.Question question) {
		Duration timeLimit = Duration.ofSeconds(question.timeLimitSeconds());
		Duration readingTime = Duration.ofSeconds(question.readingTimeSeconds());
		if (question.design() != null) {
			return new LiveQuestion(null, question.timing(), timeLimit, readingTime, question.maxPoints(), null, null,
					null, question.design());
		}
		var type = question.type();
		var values = question.values();
		var content = new ArrayList<JsonNode>();
		for (int i = 0; i < type.content().size(); i++) {
			content.add(merge(type.content().get(i), values.content().get(i)));
		}
		return new LiveQuestion(type.id(), question.timing(), timeLimit, readingTime, question.maxPoints(),
				List.copyOf(content), merge(type.input(), values.input()), merge(type.scoring(), values.scoring()), null);
	}

	/** Whether the options are first left out: not where that would leave nothing to read. */
	boolean isRead(QuestionTypes types) {
		return timing != Timing.NONE && !readingTime.isZero() && (design == null || !types.asks().hidesAll(design));
	}

	JsonNode checkAnswer(QuestionTypes types, JsonNode sent, List<FieldError> errors) {
		return design != null ? types.asks().checkAnswer(design, sent, errors)
				: types.checkAnswer(input, sent, errors);
	}

	/** Whether it has several parts, which only a design can (ADR 0029). */
	boolean several(QuestionTypes types) {
		return design != null && types.asks().parts(design) > 1;
	}

	/** Whether two checked answers are the same, so that one is a retry of the other. */
	boolean same(QuestionTypes types, Player.Submitted stored, JsonNode value) {
		if (design != null) {
			return types.asks().same(design, stored.value(), value);
		}
		// For a typed text also one in another case.
		return value.equals(stored.value()) || stored.key() != null && stored.key().equals(key(types, value));
	}

	/**
	 * @param rulings the host's, by the keys of {@link #keys}; those of a question of a type are in
	 * the answers
	 */
	List<Verdict> judge(QuestionTypes types, List<Answer> answers, Map<String, Boolean> rulings) {
		return design != null ? types.asks().judge(design, answers, rulings) : types.judge(input, scoring, answers);
	}

	/** At how many steps it comes: more than 1 only for a design with clues (ADR 0029). */
	int steps(QuestionTypes types) {
		return design != null ? types.asks().steps(design) : 1;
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
		return design != null ? types.asks().ruledByHost(design) : types.ruledByHost(input);
	}

	/**
	 * What the host rules on the answer by, or null if the host does not. An answer to a design can
	 * have several such keys, which {@link #keys} takes apart.
	 */
	String key(QuestionTypes types, JsonNode answer) {
		if (design == null) {
			return types.key(input, answer);
		}
		List<String> keys = types.asks().keys(design, answer);
		// A typed text holds no line break.
		return keys.isEmpty() ? null : String.join("\n", keys);
	}

	static Stream<String> keys(String key) {
		return key == null ? Stream.empty() : Stream.of(key.split("\n"));
	}

	/** Null if such answers are not counted. */
	Map<String, ?> counts(QuestionTypes types, List<JsonNode> answers) {
		return design != null ? types.asks().counts(design, answers) : types.counts(input, scoring, answers);
	}

	/** The files that it shows. */
	List<String> files(QuestionTypes types) {
		if (design != null) {
			return List.copyOf(types.asks().files(design).values());
		}
		return content.stream()
				.filter(block -> block.path("block").asString("").equals("media"))
				.map(block -> block.path("file").asString(""))
				.toList();
	}

	/** A block without values of its own has none, or null. */
	private static JsonNode merge(JsonNode block, JsonNode value) {
		ObjectNode merged = (ObjectNode) block.deepCopy();
		if (value instanceof ObjectNode fields) {
			merged.setAll(fields);
		}
		return merged;
	}
}
