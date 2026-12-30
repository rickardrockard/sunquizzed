package sunquizzed.error;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;

/** The checks that every text from a client goes through, and when two of them are equal. */
public final class TextChecks {

	private TextChecks() {
	}

	/** Adds the faults of a required text of at most {@code max} characters. */
	public static void check(String text, String pointer, int max, List<FieldError> errors) {
		if (isBlank(text)) {
			errors.add(FieldError.required(pointer));
			return;
		}
		if (!isStorable(text)) {
			errors.add(FieldError.invalid(pointer));
		}
		if (text.length() > max) {
			errors.add(FieldError.tooLong(pointer, max));
		}
	}

	/** In NFC, so that the two ways to write a letter such as Å give the same text. */
	public static String compose(String text) {
		return Normalizer.normalize(text, Normalizer.Form.NFC);
	}

	/** Equal for two texts that differ only in case. */
	public static String caseless(String text) {
		// Changing the case can take a text out of NFC.
		return compose(text.toUpperCase(Locale.ROOT).toLowerCase(Locale.ROOT));
	}

	/** Without the whitespace around it, including the non-breaking spaces. */
	public static String trim(String text) {
		int start = 0;
		int end = text.length();
		// All spaces are single chars, so chars can be looked at one by one.
		while (start < end && isSpace(text.charAt(start))) {
			start++;
		}
		while (end > start && isSpace(text.charAt(end - 1))) {
			end--;
		}
		return text.substring(start, end);
	}

	/** With each run of whitespace made one ordinary space. */
	public static String singleSpaces(String text) {
		var result = new StringBuilder(text.length());
		boolean space = false;
		for (int i = 0; i < text.length(); i++) {
			char c = text.charAt(i);
			if (!isSpace(c)) {
				result.append(c);
			}
			else if (!space) {
				result.append(' ');
			}
			space = isSpace(c);
		}
		return result.toString();
	}

	/** Shows nothing: only spaces, control and format characters, lone marks and fillers. */
	public static boolean isInvisible(String text) {
		return text.codePoints().allMatch(TextChecks::showsNothing);
	}

	private static boolean showsNothing(int c) {
		return isSpace(c) || switch (Character.getType(c)) {
			case Character.CONTROL, Character.FORMAT, Character.PRIVATE_USE, Character.UNASSIGNED,
					Character.NON_SPACING_MARK, Character.ENCLOSING_MARK -> true;
			// The Hangul fillers and the empty Braille pattern count as letters or symbols.
			default -> c == 0x115F || c == 0x1160 || c == 0x3164 || c == 0xFFA0 || c == 0x2800;
		};
	}

	private static boolean isSpace(int c) {
		return Character.isWhitespace(c) || Character.isSpaceChar(c);
	}

	/** Missing, or only whitespace, including the non-breaking spaces. */
	public static boolean isBlank(String text) {
		return text == null || text.codePoints().allMatch(TextChecks::isSpace);
	}

	/** PostgreSQL cannot store U+0000, and would silently replace an unpaired surrogate. */
	private static boolean isStorable(String text) {
		// A surrogate pair is one code point above U+FFFF, so a surrogate seen here has no partner.
		return text.codePoints()
				.noneMatch(c -> c == 0 || c >= Character.MIN_SURROGATE && c <= Character.MAX_SURROGATE);
	}
}
