package sunquizzed.questiontype;

import java.time.Duration;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;

import sunquizzed.flag.Flags;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The module's public service: the checks of designs and the judging of answers to them, and the
 * points that these give. It keeps no state, so it may be called from many threads at once.
 */
@Service
public class QuestionTypes {

	private final Asks asks;

	QuestionTypes(JsonMapper json, List<ContentBlock> contentBlocks, List<AskKind> askKinds, Flags flags) {
		this.asks = new Asks(json,
				contentBlocks.stream().collect(Collectors.toMap(ContentBlock::name, Function.identity())), askKinds,
				flags);
	}

	/** What there is to know about questions with a design. */
	public Asks asks() {
		return asks;
	}

	/**
	 * The points for a judged answer. A player without an answer is not judged, and gets 0.
	 *
	 * @param share from the verdict; there are no points while it is null. A partly right answer is
	 * rounded down, so that 1 point is only for a fully right one.
	 * @param elapsed from the opening of the question to the arrival of the answer
	 * @param timing of the question; only {@link Timing#SPEED} looks at {@code elapsed}
	 * @param step the last part of the question that was shown when the answer arrived
	 */
	public int points(int maxPoints, double share, Timing timing, Duration elapsed, Duration timeLimit, int step) {
		double speed = timing == Timing.SPEED ? Speed.factor(elapsed, timeLimit, step) : 1;
		double points = maxPoints * share * speed;
		// The little added keeps what is whole but for the last bits of a double.
		return Math.toIntExact(share == 1 ? Math.round(points) : (long) Math.floor(points + 1e-9));
	}

	/**
	 * The points for a judged answer to a question with several parts (ADR 0029): for each right
	 * part, less what the wrong and missed ones cost, never below 0, and without a speed bonus.
	 *
	 * @param minus of the design: {@code wrong} and {@code missed}, each 0 if left out
	 */
	public int points(int maxPoints, Tally tally, JsonNode minus) {
		return lessMinus(tally.sum() * maxPoints, tally, minus);
	}

	/**
	 * The points for a judged answer to a design with several parts: by the number of right parts
	 * where the design lists that (ADR 0036), and otherwise as
	 * {@link #points(int, Tally, JsonNode)}, where each ask may have points of its own in place of
	 * {@code maxPoints}.
	 *
	 * @param verdict with a tally, of this design
	 */
	public int points(int maxPoints, Verdict verdict, JsonNode design) {
		Tally tally = verdict.tally();
		JsonNode byCount = design.path("pointsByCount");
		if (byCount.isArray()) {
			return tally.right() == 0 ? 0 : byCount.path(tally.right() - 1).asInt();
		}
		Verdict.Weighted weighted = verdict.weighted();
		return weighted == null ? points(maxPoints, tally, design.path("minus"))
				: lessMinus(weighted.own() + weighted.plain() * maxPoints, tally, design.path("minus"));
	}

	private static int lessMinus(double gross, Tally tally, JsonNode minus) {
		// The little added keeps what is whole but for the last bits of a double.
		long points = (long) Math.floor(gross + 1e-9)
				- (long) tally.wrong() * minus.path("wrong").asInt(0)
				- (long) tally.missed() * minus.path("missed").asInt(0);
		return Math.toIntExact(Math.max(0, points));
	}
}
