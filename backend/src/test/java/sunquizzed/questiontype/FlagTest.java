package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

import sunquizzed.error.FieldError;
import sunquizzed.flag.Flags;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Flags in a design, see "Flags" in docs/contracts/studio.md (ADR 0037). */
class FlagTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();
	private static final Flags FLAGS = new Flags(JSON);

	private final Asks asks = TestQuestionTypes.create().asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static Flags.Flag flag(String country) {
		return FLAGS.all().stream().filter(flag -> flag.country().equals(country)).findFirst().orElseThrow();
	}

	private static String block(String id, String country) {
		return "{\"id\":\"%s\",\"block\":\"media\",\"file\":\"%s\"}".formatted(id, flag(country).file());
	}

	/** A flag to look at, two to click, and one that comes as a clue. */
	private static JsonNode design(String shown, String first, String second, String clue) {
		return JSON.readTree("""
				{"rows":[[{"id":"a1","blocks":[%s,%s]}],[{"id":"a2","blocks":[%s,%s]}]],
				 "stepPoints":[500],
				 "asks":[{"id":"k1","do":"click","blocks":["f1","f2"],"pick":"one","right":["f1"]}]}"""
				.formatted(block("s", shown), block("c", clue).replace("}", ",\"step\":2}"), block("f1", first),
						block("f2", second)));
	}

	private static List<JsonNode> blocks(JsonNode design) {
		return design.path("rows").valueStream()
				.flatMap(row -> row.valueStream())
				.flatMap(area -> area.path("blocks").valueStream())
				.toList();
	}

	@Test
	void theServerFillsInKindAndSizeWhateverTheClientSays() {
		var sent = JSON.readTree(design("NO", "CH", "NP", "QA").toString()
				.replace("\"block\":\"media\"", "\"block\":\"media\",\"kind\":\"sound\",\"width\":7,\"height\":9"));

		JsonNode stored = asks.check(sent, errors);

		assertThat(errors).isEmpty();
		assertThat(blocks(stored)).extracting(block -> block.path("kind").asString(), block -> block.path("width").asInt(),
				block -> block.path("height").asInt(), block -> block.has("country"))
				.containsExactly(tuple("flag", flag("NO").width(), flag("NO").height(), false),
						tuple("flag", flag("QA").width(), flag("QA").height(), false),
						tuple("flag", flag("CH").width(), flag("CH").height(), false),
						tuple("flag", flag("NP").width(), flag("NP").height(), false));
		// What a stored design holds may be sent again, as when a question is copied.
		assertThat(asks.check(stored, errors)).isEqualTo(stored);
		assertThat(errors).isEmpty();
		// As a design that comes with the app is filled in, which is not checked.
		assertThat(asks.withFlags(design("NO", "CH", "NP", "QA"))).isEqualTo(stored);
	}

	@Test
	void aCountryInARequestIsUnknownAndAFlagHasNoParts() {
		var sent = design("NO", "CH", "NP", "QA").toString();

		asks.check(JSON.readTree(sent.replaceFirst("\"block\":\"media\"", "\"block\":\"media\",\"country\":\"NO\"")),
				errors);
		asks.check(JSON.readTree(
				sent.replaceFirst("\"block\":\"media\"", "\"block\":\"media\",\"parts\":[{\"from\":0,\"to\":1}]")),
				errors);

		assertThat(errors).extracting(FieldError::pointer, error -> error.code().toString()).containsExactly(
				tuple("/design/rows/0/0/blocks/0/country", "unknown"),
				tuple("/design/rows/0/0/blocks/0/parts", "invalid"));
	}

	@Test
	void whileTheyAreReadTwoQuestionsWithOtherFlagsAreTheSame() {
		var first = asks.check(design("SE", "CH", "NP", "QA"), errors);
		var second = asks.check(design("SE", "JP", "BE", "QA"), errors);

		JsonNode read = asks.shown(first, true, false, 1);

		assertThat(read.at("/rows/1")).isEqualTo(asks.shown(second, true, false, 1).at("/rows/1"));
		assertThat(read.at("/rows/1/0/blocks/0").toString())
				.isEqualTo("{\"id\":\"f1\",\"block\":\"media\",\"width\":3,\"height\":2,\"hidden\":true}");
		assertThat(read.at("/rows/1/0/blocks/1/width").asInt()).isEqualTo(3);
		// A clue to come tells nothing at all, and the flag to look at is itself.
		assertThat(read.at("/rows/0/0/blocks/1").toString())
				.isEqualTo("{\"id\":\"c\",\"block\":\"media\",\"step\":2,\"hidden\":true}");
		assertThat(read.at("/rows/0/0/blocks/0/width").asInt()).isEqualTo(flag("SE").width());
	}

	@Test
	void theCountryIsThereOnceClosedAndNeverBefore() {
		var stored = asks.check(design("NO", "CH", "NP", "QA"), errors);

		for (JsonNode open : List.of(asks.shown(stored, true, false, 1), asks.shown(stored, false, false, 1),
				asks.shown(stored, false, false, 2))) {
			assertThat(open.toString()).doesNotContain("country", "\"NO\"", "\"CH\"", "\"NP\"", "\"QA\"");
		}
		assertThat(blocks(asks.shown(stored, false, true, 1))).extracting(block -> block.path("country").asString())
				.containsExactly("NO", "QA", "CH", "NP");
		// And is not kept.
		assertThat(stored.toString()).doesNotContain("country");
	}

	@Test
	void aTypeMayHoldAnEmptyPlaceForAFlagWhichIsNoSoundOrVideo() {
		// Four places to answer with: more than a design may hold of sound and video, and they may not be that.
		String layout = """
				{"rows":[[{"id":"a1","blocks":[{"id":"a","block":"media"%1$s},{"id":"b","block":"media"%1$s},
				  {"id":"c","block":"media"%1$s},{"id":"d","block":"media"%1$s}]}]],
				 "asks":[{"id":"k1","do":"click","blocks":["a","b","c","d"],"pick":"one"}]}""";

		var flags = asks.layout(JSON.readTree(layout.formatted(",\"kind\":\"flag\"")), errors);
		var pictures = asks.layout(JSON.readTree(layout.formatted("")), errors);

		assertThat(errors).isEmpty();
		assertThat(flags.design()).contains("\"kind\":\"flag\"").doesNotContain("file");
		assertThat(pictures.design()).doesNotContain("kind");
		assertThat(flags.key()).isNotEqualTo(pictures.key());

		asks.layout(JSON.readTree(layout.formatted(",\"kind\":\"map\"")), errors);
		assertThat(errors).extracting(FieldError::pointer).first().isEqualTo("/design/rows/0/0/blocks/0/kind");
		errors.clear();
		asks.layout(JSON.readTree(layout.formatted(",\"file\":\"%s\"".formatted(flag("NO").file()))), errors);
		assertThat(errors).extracting(FieldError::pointer).first().isEqualTo("/design/rows/0/0/blocks/0/file");
	}

	@Test
	void aWebpThatIsNoFlagIsNotFilledIn() {
		var other = JSON.readTree(design("NO", "CH", "NP", "QA").toString()
				.replace(flag("NO").file(), "00000000-0000-0000-0000-000000000000.webp"));

		assertThat(asks.withFlags(other).at("/rows/0/0/blocks/0").has("kind")).isFalse();
		assertThat(asks.shown(other, false, true, 1).at("/rows/0/0/blocks/0").has("country")).isFalse();
	}
}
