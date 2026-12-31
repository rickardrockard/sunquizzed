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

	@Test
	void whatDoesNotShowInsideANameIsTakenOut() {
		assertThat(Nicknames.check("An\u200Bna")).isEqualTo("Anna");
		assertThat(Nicknames.check("A\u2060n\uFEFFn\u0007a\u00AD\u034F\u3164")).isEqualTo("Anna");
		// A joiner between Latin letters means nothing, nor does a selector without a character.
		assertThat(Nicknames.check("\uFE0FAn\u200Dn\u200Ca")).isEqualTo("Anna");
		assertThat(Nicknames.check("An\udb40\udc41na")).isEqualTo("Anna");
		// Spaces of any kind are one.
		assertThat(Nicknames.check("Bo \u00A0\t\n Ek")).isEqualTo("Bo Ek");
	}

	/** Letters that look alike are other letters: they are kept. */
	@ParameterizedTest
	@ValueSource(strings = { "Аnna", "Åsa Öberg", "محمد", "می\u200Cخواهم",
			"क्\u200Dष", "李雷", "Γιώργος",
			// A family, a heart in colour, the flag of Scotland and a skin tone.
			"\uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC67", "\u2764\uFE0F",
			"\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC73\uDB40\uDC63\uDB40\uDC74\uDB40\uDC7F",
			"\uD83D\uDC69\uD83C\uDFFD\u200D\uD83D\uDE80", "\uD83C\uDFF3\uFE0F\u200D\uD83C\uDF08" })
	void namesInAllWritingsAndEmojiAreKept(String nickname) {
		assertThat(Nicknames.check(nickname)).isEqualTo(nickname);
	}
}
