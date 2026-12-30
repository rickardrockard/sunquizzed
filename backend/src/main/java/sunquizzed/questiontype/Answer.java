package sunquizzed.questiontype;

import java.time.Duration;

import tools.jackson.databind.JsonNode;

/**
 * One player's answer, as it is judged.
 *
 * @param value from {@link QuestionTypes#checkAnswer}
 * @param elapsed from the opening of the question to the arrival of the answer
 * @param step the last part of the question that was shown when the answer arrived
 * @param hostShare the host's ruling, from 0 to 1, or null if there is none
 */
public record Answer(JsonNode value, Duration elapsed, int step, Double hostShare) {
}
