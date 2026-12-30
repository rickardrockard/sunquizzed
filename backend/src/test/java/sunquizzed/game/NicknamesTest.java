package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;

class NicknamesTest {

	private static void assertFault(String nickname, FieldError fault) {
		assertThatThrownBy(() -> Nicknames.check(nickname)).isInstanceOfSatisfying(ValidationFailedException.class,
				refused -> assertThat(refused.errors()).containsExactly(fault));
	}

	@Test
	void spacesAroundAreTrimmedAndTheLengthCountedWithoutThem() {
		assertThat(Nicknames.check(" \t\u00A0Åsa Öberg\u3000 ")).isEqualTo("Åsa Öberg");
		assertThat(Nicknames.check("  " + "a".repeat(20) + "  ")).hasSize(20);
		assertThat(Nicknames.check("x")).isEqualTo("x");
		assertFault("a".repeat(21), FieldError.tooLong("/nickname", 20));
		// As in Java and JavaScript, a character outside the basic plane counts as two.
		assertThat(Nicknames.check("\uD83D\uDE00".repeat(10))).hasSize(20);
		assertFault("\uD83D\uDE00".repeat(11), FieldError.tooLong("/nickname", 20));
	}

	@Test
	void nicknamesAreInNfcAndCountedThatWay() {
		assertThat(Nicknames.check("A\u030Asa")).isEqualTo("\u00C5sa");
		assertThat(Nicknames.check("A\u030A".repeat(20))).isEqualTo("\u00C5".repeat(20));
		// The longest way to write one character: a letter and three marks.
		assertThat(Nicknames.check("\u03B1\u0313\u0301\u0345".repeat(20))).isEqualTo("\u1F84".repeat(20));
		assertFault("A\u030A".repeat(21), FieldError.tooLong("/nickname", 20));
		assertFault("a\u0301\u0323".repeat(100_000), FieldError.tooLong("/nickname", 20));
	}

	@ParameterizedTest
	@NullSource
	@ValueSource(strings = { "", "   ", "\u00A0\u2007\u202F" })
	void anEmptyNicknameIsRefused(String nickname) {
		assertFault(nickname, FieldError.required("/nickname"));
	}

	@ParameterizedTest
	@ValueSource(strings = { "\u200B", "\u200D\u2060\uFEFF", "\u3164", "\u115F\uFFA0", "\u2800", "\u0301",
			"\u0007", "\u202E \u200F", "\uE000", "a\u0000b", "a\uD800" })
	void anInvisibleOrUnstorableNicknameIsRefused(String nickname) {
		assertFault(nickname, FieldError.invalid("/nickname"));
	}

	/** Each of them inside a name that shows: "live" after U+202E would read "evil". */
	@ParameterizedTest
	@ValueSource(ints = { 0x061C, 0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068,
			0x2069 })
	void aMarkThatChangesTheDirectionOfTextIsRefused(int mark) {
		assertFault("a" + Character.toString(mark) + "b", FieldError.invalid("/nickname"));
	}

	/** Emoji joined by U+200D, and letters that are written from right to left. */
	@ParameterizedTest
	@ValueSource(strings = { "👨‍👩‍👧", "🏳️‍🌈 Bo", "שלום", "محمد", "Bo שלום", "می‌روم", "李雷" })
	void namesWithEmojiAndLettersOfAnyLanguagePass(String nickname) {
		assertThat(Nicknames.check(nickname)).isEqualTo(TextChecks.compose(nickname));
	}

	@ParameterizedTest
	@CsvSource({ "Åsa,åSA", "ΟΔΟΣ,οδος", "Bo,BO" })
	void nicknamesThatDifferOnlyInCaseAreTheSame(String one, String other) {
		assertThat(TextChecks.caseless(one)).isEqualTo(TextChecks.caseless(other));
	}
}
