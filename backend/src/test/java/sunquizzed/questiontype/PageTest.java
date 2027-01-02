package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** What an info page may hold, see "In a quiz" in {@code docs/contracts/pages.md}. */
class PageTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final String PAGE = """
			{"rows":[[{"id":"a1","blocks":[{"id":"t","block":"text","text":"Part 2"},
			  {"id":"s","block":"media","file":"f.mp3","parts":[{"from":0,"to":1}]},
			  {"id":"m","block":"map","view":{"west":-25,"south":34,"east":45,"north":71},"layers":["borders"],
			   "marks":[{"area":"SE"}]}]}]],"asks":[]}""";

	private final Asks asks = TestQuestionTypes.create().asks();

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	private List<FieldError> faults(String from, String to) {
		assertThat(PAGE).contains(from);
		var errors = new ArrayList<FieldError>();
		assertThat(asks.check(json(PAGE.replace(from, to)), errors)).isNull();
		return errors;
	}

	@Test
	void aDesignThatAsksNothingIsAPage() {
		var errors = new ArrayList<FieldError>();

		JsonNode stored = asks.check(json(PAGE), errors);

		assertThat(errors).isEmpty();
		assertThat(Asks.isPage(stored)).isTrue();
		assertThat(asks.parts(stored)).isZero();
		assertThat(asks.files(stored).values()).containsExactly("f.mp3");
		assertThat(Asks.isPage(json("{\"rows\":[]}"))).isFalse();
		assertThat(Asks.isPage(json("{\"asks\":{}}"))).isFalse();
		assertThat(Asks.isPage(json("[]"))).isFalse();
		assertThat(Asks.isPage(null)).isFalse();
	}

	/** Each a change of the page above: what is replaced, by what, and the only fault. */
	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '\'', value = {
			"\"asks\":[];\"asks\":[],\"minus\":{\"wrong\":1};/design/minus",
			"\"asks\":[];\"asks\":[],\"minus\":{};/design/minus",
			"\"asks\":[];\"asks\":[],\"pointsByCount\":[1,2];/design/pointsByCount",
			"\"asks\":[];\"asks\":[],\"stepPoints\":[1];/design/stepPoints",
			"\"asks\":[];\"asks\":[],\"replaceClues\":false;/design/replaceClues",
			"\"text\":\"Part 2\";\"text\":\"Part 2\",\"step\":2;/design/rows/0/0/blocks/0/step",
			"\"text\":\"Part 2\";\"text\":\"Part 2\",\"step\":1;/design/rows/0/0/blocks/0/step",
			"\"text\":\"Part 2\";\"text\":\"Part 2\",\"stays\":true;/design/rows/0/0/blocks/0/stays",
			"\"to\":1;\"to\":1,\"step\":1;/design/rows/0/0/blocks/1/parts/0/step",
			"\"to\":1;\"to\":1,\"step\":2;/design/rows/0/0/blocks/1/parts/0/step",
			"\"layers\":[\"borders\"];\"layers\":[\"borders\"],\"layerSteps\":{\"borders\":2};/design/rows/0/0/blocks/2/layerSteps",
			"\"block\":\"text\",\"text\":\"Part 2\";\"block\":\"field\";/design/rows/0/0/blocks/0",
			"\"block\":\"text\",\"text\":\"Part 2\";\"block\":\"scale\",\"min\":1,\"max\":2;/design/rows/0/0/blocks/0" })
	void whatAPageMayNotHoldIsInvalidWhereItStands(String from, String to, String pointer) {
		assertThat(faults(from, to)).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(tuple(pointer, "invalid"));
	}

	@Test
	void theLimitsOfAQuestionHoldForAPage() {
		assertThat(faults("\"Part 2\"", "\"" + "x".repeat(301) + "\""))
				.containsExactly(FieldError.tooLong("/design/rows/0/0/blocks/0/text", 300));
		assertThat(faults("\"Part 2\"", "\" \""))
				.containsExactly(FieldError.required("/design/rows/0/0/blocks/0/text"));
		var errors = new ArrayList<FieldError>();
		assertThat(asks.check(json("{\"rows\":[],\"asks\":[]}"), errors)).isNull();
		assertThat(errors).containsExactly(FieldError.tooFew("/design/rows", 1));
		String sound = "{\"id\":\"s%d\",\"block\":\"media\",\"file\":\"f.mp3\"},";
		assertThat(faults("{\"id\":\"s\",", sound.formatted(1) + sound.formatted(2) + sound.formatted(3)
				+ "{\"id\":\"s\",")).containsExactly(FieldError.tooMany("/design/rows", 3));
	}

	@Test
	void aTypeIsNeverAPage() {
		var errors = new ArrayList<FieldError>();

		assertThat(asks.layout(json("{\"rows\":[[{\"id\":\"a\",\"blocks\":[{\"id\":\"b\",\"block\":\"text\"}]}]],"
				+ "\"asks\":[]}"), errors)).isNull();

		assertThat(errors).containsExactly(FieldError.tooFew("/design/asks", 1));
	}
}
