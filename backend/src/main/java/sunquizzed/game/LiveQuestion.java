package sunquizzed.game;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * A question as it is played: each block of its type with the question's values merged in. Nothing
 * here is changed once it is made. Players see {@code content} and {@code input}; {@code scoring}
 * is secret until the question has closed. The {@code timeLimit} counts for nothing with
 * {@link Timing#NONE}.
 */
record LiveQuestion(UUID typeId, Timing timing, Duration timeLimit, Duration readingTime, int maxPoints, List<JsonNode> content,
		JsonNode input, JsonNode scoring) {

	static LiveQuestion of(QuizCopy.Question question) {
		var type = question.type();
		var values = question.values();
		var content = new ArrayList<JsonNode>();
		for (int i = 0; i < type.content().size(); i++) {
			content.add(merge(type.content().get(i), values.content().get(i)));
		}
		return new LiveQuestion(type.id(), question.timing(), Duration.ofSeconds(question.timeLimitSeconds()),
				Duration.ofSeconds(question.readingTimeSeconds()), question.maxPoints(), List.copyOf(content), merge(type.input(), values.input()), merge(type.scoring(), values.scoring()));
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
