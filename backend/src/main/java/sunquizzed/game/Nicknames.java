package sunquizzed.game;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;

/** The rules of a nickname, see "Joining" in {@code docs/contracts/live-game.md}. */
public final class Nicknames {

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

	private static final int JOINER = 0x200D;
	private static final int NON_JOINER = 0x200C;
	/** The flag that tag characters spell a region after. */
	private static final int BLACK_FLAG = 0x1F3F4;

	/**
	 * Without the invisible and control characters that a name has no use for, and with each run of
	 * spaces, of any kind, made one ordinary space. Kept are what some writing and emoji need: the
	 * joiners between such characters, the selectors after a visible one, and the tags of a flag.
	 * The marks that change the direction of text and what cannot be stored stay, to be refused.
	 */
	static String cleaned(String name) {
		int[] all = name.codePoints().toArray();
		var kept = new StringBuilder(name.length());
		boolean space = false;
		boolean flag = false;
		int before = -1;
		for (int i = 0; i < all.length; i++) {
			int c = all[i];
			boolean tag = c >= 0xE0020 && c <= 0xE007F;
			flag = c == BLACK_FLAG || flag && tag;
			if (Character.isSpaceChar(c) || Character.isWhitespace(c)) {
				if (!space) {
					kept.append(' ');
				}
				space = true;
				before = -1;
				continue;
			}
			if (c == JOINER || c == NON_JOINER) {
				if (!joins(before) || i + 1 == all.length || !joins(all[i + 1])) {
					continue;
				}
			}
			else if (isSelector(c)) {
				if (before < 0 || isSelector(before)) {
					continue;
				}
			}
			else if (tag) {
				if (!flag) {
					continue;
				}
			}
			else if (isHidden(c)) {
				continue;
			}
			kept.appendCodePoint(c);
			space = false;
			before = c;
		}
		return kept.toString().strip();
	}

	/** Whether a joiner next to the character can mean something: not in Latin, Greek or Cyrillic. */
	private static boolean joins(int c) {
		if (c < 0x80) {
			return false;
		}
		Character.UnicodeScript script = Character.UnicodeScript.of(c);
		return script != Character.UnicodeScript.LATIN && script != Character.UnicodeScript.GREEK
				&& script != Character.UnicodeScript.CYRILLIC
				&& (isSelector(c) || !isHidden(c) && !Character.isSpaceChar(c));
	}

	/** A variation selector, which chooses how the character before it looks. */
	private static boolean isSelector(int c) {
		return c >= 0xFE00 && c <= 0xFE0F || c >= 0xE0100 && c <= 0xE01EF || c >= 0x180B && c <= 0x180D
				|| c == 0x180F;
	}

	private static boolean isHidden(int c) {
		if (c == 0 || c == 0x061C || c == 0x200E || c == 0x200F || c >= 0x202A && c <= 0x202E
				|| c >= 0x2066 && c <= 0x2069) {
			return false;
		}
		int type = Character.getType(c);
		return type == Character.CONTROL || type == Character.FORMAT
				// Fillers and blanks, which count as letters, marks or symbols.
				|| c == 0x034F || c == 0x115F || c == 0x1160 || c == 0x17B4 || c == 0x17B5 || c == 0x2800
				|| c == 0x3164 || c == 0xFFA0;
	}

	/** A name that is not typed as a nickname, cut to the length of one. */
	static String shortened(String sent) {
		String name = cleaned(sent);
		if (name.isEmpty()) {
			return SavedGame.FORGOTTEN;
		}
		if (name.length() <= MAX_LENGTH) {
			return name;
		}
		// Never half of a character.
		int end = Character.isHighSurrogate(name.charAt(MAX_LENGTH - 1)) ? MAX_LENGTH - 1 : MAX_LENGTH;
		return name.substring(0, end).strip();
	}

	/** The nickname in NFC without the spaces around it, or {@code validation_failed}. */
	public static String check(String sent) {
		String nickname = sent == null ? null : cleaned(sent);
		// Something was sent, but nothing that shows.
		if (nickname != null && nickname.isEmpty() && !TextChecks.isBlank(sent)) {
			throw new ValidationFailedException(List.of(FieldError.invalid("/nickname")));
		}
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
