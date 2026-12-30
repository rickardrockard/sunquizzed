package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.core.io.ClassPathResource;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Sound and video in a design, and their parts (ADR 0033). */
class SoundTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final String DESIGN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"media","file":"song.m4a","kind":"video",
			   "parts":[{"from":0,"to":10},{"from":14.5,"to":20},{"from":62.25,"to":75,"step":2},{"from":3,"to":3.5,"step":3}]},
			  {"id":"f","block":"field"}]}]],
			 "stepPoints":[500,100],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":[]}}]}""";

	private final Asks asks = TestQuestionTypes.create().asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	@Test
	void theServerSaysWhatKindAFileIsAndAPartIsAClue() {
		JsonNode stored = asks.check(json(DESIGN), errors);

		assertThat(errors).isEmpty();
		assertThat(stored.at("/rows/0/0/blocks/0/kind").asString()).isEqualTo("sound");
		assertThat(stored.at("/rows/0/0/blocks/0/parts")).isEqualTo(json(DESIGN).at("/rows/0/0/blocks/0/parts"));
		assertThat(asks.steps(stored)).isEqualTo(3);
		assertThat(asks.check(json(DESIGN.replace("song.m4a", "song.mp4")), errors).at("/rows/0/0/blocks/0/kind")
				.asString()).isEqualTo("video");
		assertThat(asks.check(json(DESIGN.replace("song.m4a", "song.jpg").replaceAll("(?s),\\s*\"parts\".*?]},", "},")
				.replace(",\n \"stepPoints\":[500,100]", "")), errors).at("/rows/0/0/blocks/0").has("kind")).isFalse();
	}

	@Test
	void aPartStillToComeHasNoTimes() {
		JsonNode first = asks.shown(json(DESIGN), false, false, 1);

		assertThat(first.at("/rows/0/0/blocks/0/parts")).isEqualTo(json(
				"[{\"from\":0,\"to\":10},{\"from\":14.5,\"to\":20},{\"step\":2,\"hidden\":true},{\"step\":3,\"hidden\":true}]"));
		assertThat(first.toString()).doesNotContain("62.25", "75", "3.5");
		assertThat(asks.shown(json(DESIGN), false, false, 2).toString()).contains("62.25").doesNotContain("3.5");
		assertThat(asks.shown(json(DESIGN), false, true, 1).at("/rows/0/0/blocks/0/parts/3/to").asDouble())
				.isEqualTo(3.5);
		assertThat(asks.withoutFilesOfParts(first).toString()).doesNotContain("song").contains("\"kind\"");
	}

	@Test
	void theTimeOfAStepHoldsItsPartsTheSilencesAndOneSecondRoundedUp() {
		// 10 + 5.5 s, half a second between them and 1 more.
		assertThat(asks.partsSeconds(json(DESIGN), 1)).isEqualTo(17);
		assertThat(asks.partsSeconds(json(DESIGN), 2)).isEqualTo(14);
		assertThat(asks.partsSeconds(json(DESIGN), 3)).isEqualTo(2);
		assertThat(asks.partsSeconds(json(DESIGN), 4)).isZero();
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"\"from\":0,;\"from\":-1,;/design/rows/0/0/blocks/0/parts/0/from;out_of_range",
			"\"to\":10};\"to\":14401};/design/rows/0/0/blocks/0/parts/0/to;out_of_range",
			"\"from\":14.5;\"from\":14.505;/design/rows/0/0/blocks/0/parts/1/from;invalid",
			"\"to\":3.5;\"to\":3.49;/design/rows/0/0/blocks/0/parts/3/to;invalid",
			"\"from\":0,;``;/design/rows/0/0/blocks/0/parts/0/from;required",
			"\"from\":0,;\"from\":0,\"at\":1,;/design/rows/0/0/blocks/0/parts/0/at;unknown",
			"\"step\":2;\"step\":9;/design/rows/0/0/blocks/0/parts/2/step;out_of_range",
			"\"step\":2;\"step\":3;/design/rows/0/0/blocks/0/parts/2/step;invalid",
			"\"file\":\"song.m4a\";\"file\":\"song.jpg\";/design/rows/0/0/blocks/0/parts;invalid",
			"\"to\":10},;\"to\":10,\"step\":3},{\"from\":0,\"to\":1,\"step\":1},;/design/rows/0/0/blocks/0/parts/1/step;out_of_range",
			"\"block\":\"media\",;\"block\":\"media\",\"step\":3,;/design/rows/0/0/blocks/0/parts/2/step;invalid",
			"\"stepPoints\":[500,100],;``;/design/stepPoints;required" })
	void aFaultInAPartIsNamedWhereItIs(String from, String to, String pointer, String code) {
		assertThat(DESIGN).contains(from);

		asks.check(json(DESIGN.replace(from, to)), errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).contains(tuple(pointer, code));
	}

	@Test
	void partsAreOneToTwelveAndOneComesWithTheBlock() {
		String parts = "\"parts\":[%s],";
		String field = "{\"rows\":[[{\"id\":\"a\",\"blocks\":[{\"id\":\"s\",\"block\":\"media\",\"file\":\"x.mp3\",%s"
				+ "\"step\":2},{\"id\":\"f\",\"block\":\"field\"}]}]],\"stepPoints\":[1],"
				+ "\"asks\":[{\"id\":\"k\",\"do\":\"type\",\"blocks\":[\"f\"],\"right\":{\"texts\":[\"x\"]}}]}";
		asks.check(json(field.formatted(parts.formatted(""))), errors);
		asks.check(json(field.formatted(parts.formatted("{\"from\":0,\"to\":1},".repeat(12) + "{\"from\":0,\"to\":1}"))),
				errors);
		asks.check(json(field.formatted(parts.formatted("{\"from\":0,\"to\":1,\"step\":3}"))), errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.contains(tuple("/design/rows/0/0/blocks/0/parts", "too_few"),
						tuple("/design/rows/0/0/blocks/0/parts", "too_many"),
						tuple("/design/rows/0/0/blocks/0/parts", "invalid"));
	}

	@Test
	void atMostThreeAndNoneToAnswerWithOrOn() {
		String block = "{\"id\":\"s%d\",\"block\":\"media\",\"file\":\"x.mp3\"}";
		String four = "{\"rows\":[[{\"id\":\"a\",\"blocks\":[" + block.formatted(1) + "," + block.formatted(2) + ","
				+ block.formatted(3) + "," + block.formatted(4) + ",{\"id\":\"f\",\"block\":\"field\"}]}]],"
				+ "\"asks\":[{\"id\":\"k\",\"do\":\"type\",\"blocks\":[\"f\"],\"right\":{\"texts\":[\"x\"]}}]}";
		asks.check(json(four), errors);
		assertThat(errors).containsExactly(FieldError.tooMany("/design/rows", 3));

		errors.clear();
		asks.check(json("{\"rows\":[[{\"id\":\"a\",\"blocks\":[" + block.formatted(1)
				+ ",{\"id\":\"t\",\"block\":\"text\",\"text\":\"t\"}]}]],"
				+ "\"asks\":[{\"id\":\"k\",\"do\":\"click\",\"blocks\":[\"s1\",\"t\"],\"pick\":\"one\",\"right\":[\"t\"]}]}"),
				errors);
		assertThat(errors).containsExactly(FieldError.invalid("/design/rows/0/0/blocks/0/file"));
	}

	@Test
	void aTypeSaysWhatAnEmptyPlaceIsForAndHasNoParts() {
		String layout = "{\"rows\":[[{\"id\":\"a\",\"blocks\":[{\"id\":\"s\",\"block\":\"media\",%s},"
				+ "{\"id\":\"f\",\"block\":\"field\"}]}]],\"asks\":[{\"id\":\"k\",\"do\":\"type\",\"blocks\":[\"f\"]}]}";

		assertThat(asks.layout(json(layout.formatted("\"kind\":\"sound\"")), errors).design()).contains("\"sound\"");
		assertThat(errors).isEmpty();
		assertThat(asks.layout(json(layout.formatted("\"kind\":\"sound\"")), errors).key())
				.isNotEqualTo(asks.layout(json(layout.formatted("\"kind\":\"video\"")), errors).key());

		asks.layout(json(layout.formatted("\"kind\":\"picture\"")), errors);
		asks.layout(json(layout.formatted("\"parts\":[{\"from\":0,\"to\":1}]")), errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.contains(tuple("/design/rows/0/0/blocks/0/kind", "invalid"),
						tuple("/design/rows/0/0/blocks/0/parts", "invalid"));
	}

	/** The migration that adds the built-in type holds the layout and key that the app would make. */
	@Test
	void theBuiltInTypeIsStoredAsTheAppWould() throws IOException {
		var layout = asks.layout(json("""
				{"rows":[[{"id":"a","blocks":[{"id":"t","block":"text"}]}],
				  [{"id":"b","blocks":[{"id":"s","block":"media","kind":"sound"}]}],
				  [{"id":"c","blocks":[{"id":"f","block":"field"}]}]],
				 "asks":[{"id":"k","do":"type","blocks":["f"]}]}"""), errors);

		assertThat(errors).isEmpty();
		try (var in = new ClassPathResource("db/migration/V26__add_listen_and_answer_type.sql").getInputStream()) {
			assertThat(new String(in.readAllBytes(), StandardCharsets.UTF_8))
					.contains("'" + layout.design() + "'", "'" + layout.key() + "'");
		}
	}
}
