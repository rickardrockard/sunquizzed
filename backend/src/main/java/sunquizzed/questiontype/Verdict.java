package sunquizzed.questiontype;

/**
 * @param share how correct an answer is, from 0 to 1, or null while it waits for the host; of
 * several parts, the sum of their shares by their number
 * @param tally of a question with several parts, once judged; otherwise null
 * @param weighted of a design where an ask has points of its own (ADR 0036), once judged;
 * otherwise null
 */
public record Verdict(Double share, Tally tally, Weighted weighted) {

	/**
	 * The shares of the parts where asks differ in what they give.
	 *
	 * @param own the shares of the parts of asks with points, each by those points
	 * @param plain the sum of the shares of the other parts
	 */
	public record Weighted(double own, double plain) {
	}

	public Verdict {
		// Also refuses NaN, which every comparison is false for.
		if (share != null && !(share >= 0 && share <= 1)) {
			throw new IllegalArgumentException("A share is from 0 to 1: " + share);
		}
	}

	public Verdict(Double share) {
		this(share, null);
	}

	public Verdict(Double share, Tally tally) {
		this(share, tally, null);
	}
}
