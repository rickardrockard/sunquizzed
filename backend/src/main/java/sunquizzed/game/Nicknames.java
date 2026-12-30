package sunquizzed.game;

import java.util.ArrayList;
import java.util.regex.Pattern;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;

/** The rules of a nickname, see "Joining" in {@code docs/contracts/live-game.md}. */
final class Nicknames {

	static final int MAX_LENGTH = 20;
	/** No shorter text than this becomes too long by being composed. */
	private static final int MAX_DECOMPOSED_LENGTH = 4 * MAX_LENGTH;
	/**
	 * The invisible marks that change the direction of the text around them (Unicode's
	 * Bidi_Control), so that "evil" after U+202E is shown as "live". Letters written from right to
	 * left need none of them.
	 */
	private static final Pattern DIRECTION_MARKS = Pattern
			.compile("[\\u061C\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]");

	private Nicknames() {
	}

	/** A name that is not typed as a nickname, cut to the length of one. */
	static String shortened(String name) {
		if (name.length() <= MAX_LENGTH) {
			return name;
		}
		// Never half of a character.
		int end = Character.isHighSurrogate(name.charAt(MAX_LENGTH - 1)) ? MAX_LENGTH - 1 : MAX_LENGTH;
		return name.substring(0, end).strip();
	}

	/** The nickname in NFC without the spaces around it, or {@code validation_failed}. */
	static String check(String sent) {
		String nickname = sent == null ? null : TextChecks.trim(sent);
		// Composing a very long run of marks is slow, so such a text is refused as it is.
		if (nickname != null && nickname.length() <= MAX_DECOMPOSED_LENGTH) {
			nickname = TextChecks.compose(nickname);
		}
		var errors = new ArrayList<FieldError>();
		TextChecks.check(nickname, "/nickname", MAX_LENGTH, errors);
		if (errors.isEmpty()
				&& (TextChecks.isInvisible(nickname) || DIRECTION_MARKS.matcher(nickname).find())) {
			errors.add(FieldError.invalid("/nickname"));
		}
		ValidationFailedException.throwIfAny(errors);
		return nickname;
	}

}
