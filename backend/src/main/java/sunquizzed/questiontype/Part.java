package sunquizzed.questiontype;

/**
 * One thing that is judged by itself (ADR 0029): right with a share above 0, wrong with 0, or missed.
 *
 * @param filled false if the player filled nothing in: the part is missed
 * @param share how right, from 0 to 1, or null while it waits for the host
 */
record Part(boolean filled, Double share) {

	static final Part MISSED = new Part(false, 0.0);

	static Part of(double share) {
		return new Part(true, share);
	}
}
