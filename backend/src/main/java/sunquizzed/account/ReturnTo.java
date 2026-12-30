package sunquizzed.account;

import java.util.regex.Pattern;

/** The page to come back to after a login: only a path within the app. */
final class ReturnTo {

	/**
	 * A slash that no second one follows, then only what a URI may hold as it is. So no backslash,
	 * which browsers read as a slash; no white space or control character, which they drop or which
	 * would end the header; and nothing outside ASCII.
	 */
	private static final Pattern PATH = Pattern
			.compile("/(?!/)[A-Za-z0-9\\-._~!$&'()*+,;=:@%/?#\\[\\]]{0,500}");

	private ReturnTo() {
	}

	/** The path, or {@code /} if it is not one. */
	static String path(String wanted) {
		return wanted != null && PATH.matcher(wanted).matches() ? wanted : "/";
	}
}
