package sunquizzed.questiontype;

import java.util.List;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;

/** A text that a client typed as an answer, or listed as one that is accepted. */
final class TypedText {

	static final int MAX_LENGTH = 100;
	/** No shorter text than this becomes too long by being composed. */
	private static final int MAX_DECOMPOSED_LENGTH = 4 * MAX_LENGTH;

	private TypedText() {
	}

	/** Trimmed, with runs of spaces made one, and in NFC; null stays null. */
	static String normalize(String sent) {
		if (sent == null) {
			return null;
		}
		String text = TextChecks.singleSpaces(TextChecks.trim(sent));
		// Composing a very long run of marks is slow, so such a text is left to be refused as it is.
		return text.length() > MAX_DECOMPOSED_LENGTH ? text : TextChecks.compose(text);
	}

	/** Adds the faults of a normalized text. */
	static void check(String text, String pointer, List<FieldError> errors) {
		int before = errors.size();
		TextChecks.check(text, pointer, MAX_LENGTH, errors);
		if (errors.size() == before && TextChecks.isInvisible(text)) {
			errors.add(FieldError.invalid(pointer));
		}
	}

	/** Equal for two answers that the host rules on as one (ADR 0015). */
	static String key(String normalized) {
		return TextChecks.caseless(normalized);
	}
}
