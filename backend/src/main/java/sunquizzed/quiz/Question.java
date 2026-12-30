package sunquizzed.quiz;

import java.util.List;
import java.util.UUID;

import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/**
 * A stored question. Its values are passed on as stored, without being interpreted.
 *
 * @param timing or null while the question follows the quiz
 */
record Question(UUID id, UUID typeId, Timing timing, int timeLimitSeconds, int readingTimeSeconds, int maxPoints,
		List<JsonNode> content, JsonNode input, JsonNode scoring) {
}
