package sunquizzed.questiontype;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonInclude;

import tools.jackson.databind.JsonNode;

/** The rules of one player's answer to a design, where there is no host: practice and shared quizzes. */
public final class Judging {

	/** As the result of a player in a live game. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	public record Judged(double share, int points, Integer right, Integer wrong, Integer missed, JsonNode shares,
			int maxPoints) {
	}

	private Judging() {
	}

	/** What a right part, or a right answer, gives at a step. */
	public static int maxPoints(JsonNode design, int first, int step) {
		return step > 1 ? design.path("stepPoints").path(step - 2).asInt() : first;
	}

	/**
	 * As a live game judges (ADR 0029). A typed text without a ruling must not be asked about.
	 *
	 * @param value a checked answer, empty if there is none
	 * @param rulings by the keys of {@link Asks#keys}
	 * @param maxPoints at the step where the answer arrived
	 */
	public static Judged judge(QuestionTypes types, JsonNode design, JsonNode value, Map<String, Boolean> rulings,
			Timing timing, int maxPoints, Duration elapsed, Duration timeLimit) {
		Verdict verdict = types.asks()
				.judge(design, List.of(new Answer(value, elapsed, 0, null)), rulings)
				.getFirst();
		Tally tally = verdict.tally();
		if (tally == null) {
			return new Judged(verdict.share(),
					types.points(maxPoints, verdict.share(), timing, elapsed, timeLimit, 0), null, null, null, null,
					maxPoints);
		}
		return new Judged(verdict.share(), types.points(maxPoints, tally, design.path("minus")), tally.right(),
				tally.wrong(), tally.missed(), types.asks().shares(design, value, rulings), maxPoints);
	}

	/** The rulings on an answer that has no host: what is not listed is wrong. */
	public static Map<String, Boolean> unlisted(Asks asks, JsonNode design, JsonNode value) {
		var rulings = new HashMap<String, Boolean>();
		for (String key : asks.keys(design, value)) {
			// The id of an ask holds no colon.
			if (asks.share(design, key.substring(0, key.indexOf(':')), value, Map.of()) == null) {
				rulings.put(key, false);
			}
		}
		return rulings;
	}

	/** The asks whose typed text cannot be told right from wrong: none lists what is right. */
	public static List<String> unjudgeable(JsonNode design) {
		var asks = new ArrayList<String>();
		for (JsonNode ask : design.path("asks")) {
			if (ask.path("do").asString("").equals("type") && ask.path("right").path("texts").isArray()
					&& ask.path("right").path("texts").isEmpty()) {
				asks.add(ask.path("id").asString());
			}
		}
		return asks;
	}

	/** Whether the options are first left out: not where that would leave nothing to read. */
	public static boolean isRead(Asks asks, JsonNode design, Timing timing, Duration readingTime) {
		return timing != Timing.NONE && !readingTime.isZero() && !asks.hidesAll(design);
	}

	/**
	 * The time of a step: a clue's holds its parts of sound and video too. Those of the first are
	 * partly played while the question is read.
	 */
	public static Duration stepTime(Asks asks, JsonNode design, int step, Timing timing, Duration timeLimit,
			Duration readingTime) {
		if (asks.steps(design) == 1) {
			return timeLimit;
		}
		Duration parts = Duration.ofSeconds(asks.partsSeconds(design, step));
		if (step == 1 && isRead(asks, design, timing, readingTime)) {
			parts = parts.minus(readingTime);
		}
		return parts.isNegative() ? timeLimit : timeLimit.plus(parts);
	}
}
