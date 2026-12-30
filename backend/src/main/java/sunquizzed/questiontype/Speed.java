package sunquizzed.questiontype;

import java.time.Duration;

/** What an answer's timing is worth, whatever the question and however it was judged. */
final class Speed {

	private Speed() {
	}

	/**
	 * The time bonus: from 1 for an answer at once, falling evenly to 0.5 at the time limit and
	 * staying there. It does not depend on the step.
	 */
	static double factor(Duration elapsed, Duration timeLimit, int step) {
		double left = (double) timeLimit.minus(elapsed).toNanos() / timeLimit.toNanos();
		return 0.5 + 0.5 * Math.clamp(left, 0, 1);
	}
}
