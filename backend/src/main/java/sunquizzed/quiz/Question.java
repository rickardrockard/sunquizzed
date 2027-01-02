package sunquizzed.quiz;

import java.util.Optional;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/**
 * A stored question, or an info page, whose design asks nothing. The design is passed on as stored,
 * without being interpreted. A page has nothing but {@code id} and {@code design}: the rest is null,
 * and missing in an answer.
 *
 * @param timing empty, and null in an answer, while the question follows the quiz
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
record Question(UUID id, Optional<Timing> timing, Integer timeLimitSeconds, Integer readingTimeSeconds,
		Integer maxPoints, JsonNode design) {
}
