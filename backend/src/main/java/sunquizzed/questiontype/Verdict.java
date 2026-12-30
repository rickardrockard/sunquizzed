package sunquizzed.questiontype;

/**
 * @param share how correct an answer is, from 0 to 1, or null while it waits for the host; of
 * several parts, the sum of their shares by their number
 * @param tally of a question with several parts, once judged; otherwise null
 */
public record Verdict(Double share, Tally tally) {

	public Verdict {
		// Also refuses NaN, which every comparison is false for.
		if (share != null && !(share >= 0 && share <= 1)) {
			throw new IllegalArgumentException("A share is from 0 to 1: " + share);
		}
	}

	public Verdict(Double share) {
		this(share, null);
	}
}
