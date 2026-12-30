package sunquizzed.quiz;

import java.util.List;
import java.util.UUID;

import static com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/**
 * A stored question. Its values are passed on as stored, without being interpreted.
 *
 * <p>It has a {@code design}, or else the other values that may be missing.
 *
 * @param timing or null while the question follows the quiz
 */
record Question(UUID id, @JsonInclude(NON_NULL) UUID typeId, Timing timing, int timeLimitSeconds,
		int readingTimeSeconds, int maxPoints, @JsonInclude(NON_NULL) List<JsonNode> content,
		@JsonInclude(NON_NULL) JsonNode input, @JsonInclude(NON_NULL) JsonNode scoring,
		@JsonInclude(NON_NULL) JsonNode design) {
}
