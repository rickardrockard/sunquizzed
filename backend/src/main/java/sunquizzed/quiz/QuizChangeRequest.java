package sunquizzed.quiz;

import io.swagger.v3.oas.annotations.media.Schema;
import tools.jackson.databind.JsonNode;

/** What to change of a quiz; what is null stays. Timing and playback are read as any JSON, like the ids. */
record QuizChangeRequest(String title,
		@Schema(type = "string", allowableValues = { "speed", "limit", "none" }) JsonNode timing,
		@Schema(type = "string", allowableValues = { "host", "players" }) JsonNode playback) {
}
