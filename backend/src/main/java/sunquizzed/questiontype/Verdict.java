package sunquizzed.questiontype;

/** @param share how correct an answer is, from 0 to 1, or null while it waits for the host */
public record Verdict(Double share) {

	public Verdict {
		// Also refuses NaN, which every comparison is false for.
		if (share != null && !(share >= 0 && share <= 1)) {
			throw new IllegalArgumentException("A share is from 0 to 1: " + share);
		}
	}
}
