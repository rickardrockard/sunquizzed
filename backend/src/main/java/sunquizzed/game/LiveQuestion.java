package sunquizzed.game;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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

	List<Verdict> judge(QuestionTypes types, List<Answer> answers) {
		return design != null ? types.asks().judge(design, answers) : types.judge(input, scoring, answers);
	}

	boolean ruledByHost(QuestionTypes types) {
		return design == null && types.ruledByHost(input);
	}

	/** What the host rules on the answer by, or null if the host does not. */
	String key(QuestionTypes types, JsonNode answer) {
		return design != null ? null : types.key(input, answer);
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
