package sunquizzed.quiz;

import java.util.List;

import io.swagger.v3.oas.annotations.media.Schema;
import tools.jackson.databind.JsonNode;

/**
 * The ids are read as any JSON, so that a PUT can ignore {@code id} whatever it holds, and so that
 * {@link RequestChecks} decides what a bad id is.
 */
record QuestionRequest(
		@Schema(type = "string", format = "uuid") JsonNode id,
		@Schema(type = "string", format = "uuid") JsonNode typeId,
		@Schema(type = "string", allowableValues = { "speed", "limit", "none" }, nullable = true) JsonNode timing,
		Integer timeLimitSeconds, Integer readingTimeSeconds,
		Integer maxPoints, List<JsonNode> content, JsonNode input, JsonNode scoring, JsonNode design) {
}
