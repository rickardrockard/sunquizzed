package sunquizzed.share;

import java.time.Duration;

import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/** A question as the share holds it, with what is right: never send it as it is. */
record Asked(Timing timing, int timeLimitSeconds, int readingTimeSeconds, int maxPoints, JsonNode design) {

	Duration timeLimit() {
		return Duration.ofSeconds(timeLimitSeconds);
	}

	Duration readingTime() {
		return Duration.ofSeconds(readingTimeSeconds);
	}
}
