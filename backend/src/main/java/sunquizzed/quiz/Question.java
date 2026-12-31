package sunquizzed.quiz;

import java.util.UUID;

import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/**
 * A stored question. Its design is passed on as stored, without being interpreted.
 *
 * @param timing or null while the question follows the quiz
 */
record Question(UUID id, Timing timing, int timeLimitSeconds, int readingTimeSeconds, int maxPoints, JsonNode design) {
}
