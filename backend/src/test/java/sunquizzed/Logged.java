package sunquizzed;

import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Picks out of captured output what some threads wrote. All of it holds also what the threads of
 * other applications, cached from earlier tests, write meanwhile.
 */
public final class Logged {

	private static final Pattern START = Pattern.compile("^\\d{4}-\\d\\d-\\d\\dT");
	private static final Pattern THREAD = Pattern.compile(" --- (?:\\[[^\\]]*\\] )?\\[([^\\]]*)\\]");

	private Logged() {
	}

	/** What the thread of the test wrote. */
	public static String here(CharSequence output) {
		String name = Thread.currentThread().getName();
		// The log keeps the end of a long name.
		return by(output, name::endsWith);
	}

	/**
	 * The log entries of the threads that match, each with the lines that follow it, as a stack
	 * trace does. Lines before the first entry are kept.
	 */
	public static String by(CharSequence output, Predicate<String> thread) {
		var kept = new StringBuilder();
		boolean keep = true;
		for (String line : output.toString().split("\n")) {
			if (START.matcher(line).find()) {
				Matcher named = THREAD.matcher(line);
				keep = !named.find() || thread.test(named.group(1).strip());
			}
			if (keep) {
				kept.append(line).append('\n');
			}
		}
		return kept.toString();
	}
}
