package sunquizzed.questiontype;

/**
 * How right a value is that is some way off: all right within {@code full}, not at all from
 * {@code none}, and evenly between. The unit is the caller's.
 */
final class Falloff {

	private Falloff() {
	}

	/**
	 * @param off how far from the right value, at least 0
	 * @param none at least {@code full}; equal to it means all or nothing
	 */
	static double share(double off, double full, double none) {
		if (off <= full) {
			return 1;
		}
		return off >= none ? 0 : (none - off) / (none - full);
	}
}
