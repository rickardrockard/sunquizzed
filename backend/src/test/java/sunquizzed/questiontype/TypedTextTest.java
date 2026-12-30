package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

import sunquizzed.error.FieldError;

/** A typed text: as it is kept, refused, and ruled on as one with others. */
class TypedTextTest {

	private static List<String> faults(String sent) {
		var errors = new ArrayList<FieldError>();
		TypedText.check(TypedText.normalize(sent), "/text", errors);
		return errors.stream().map(error -> error.code().toString()).toList();
	}

	@Test
	void itIsKeptTrimmedWithSingleSpacesAndComposed() {
		assertThat(TypedText.normalize("  A\u030Asa \t\n Öberg  ")).isEqualTo("Åsa Öberg");
		assertThat(TypedText.normalize(null)).isNull();
	}

	@Test
	void anEmptyALongAndAnInvisibleOneAreRefused() {
		assertThat(faults("x".repeat(100))).isEmpty();
		assertThat(faults(" ")).containsExactly("required");
		assertThat(faults("x".repeat(101))).containsExactly("too_long");
		assertThat(faults("\u200B")).containsExactly("invalid");
	}

	@Test
	void equalTextsHaveOneKey() {
		assertThat(Stream.of(" Åsa  Öberg ", "ÅSA ÖBERG", "a\u030Asa\u00A0öberg")
				.map(text -> TypedText.key(TypedText.normalize(text)))
				.distinct()).containsExactly("åsa öberg");
		assertThat(TypedText.key("Asa oberg")).isNotEqualTo("åsa öberg");
		assertThat(TypedText.key("Åsa, Öberg")).isNotEqualTo("åsa öberg");
	}
}
