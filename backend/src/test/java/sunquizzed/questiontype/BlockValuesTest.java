package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import sunquizzed.error.ApiException;
import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The rules of the blocks and their limits, without a database. */
class BlockValuesTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final QuestionTypes types = new QuestionTypes(null, JSON, List.of(new TextBlock()),
			List.of(new ChoiceBlock()), List.of(new ChoiceMatchBlock()), List.of());

	private static final QuestionType MULTIPLE = type("""
			[{"block":"text"}]""", """
			{"block":"choice","multiple":true}""");
	private static final QuestionType SINGLE = type("""
			[{"block":"text"}]""", """
			{"block":"choice","multiple":false}""");
	private static final QuestionType TRUE_OR_FALSE = type("""
			[{"block":"text"}]""", """
			{"block":"choice","multiple":false,
			 "options":[{"id":"true","text":"True"},{"id":"false","text":"False"}]}""");
	private static final QuestionType TWO_TEXTS = type("""
			[{"block":"text"},{"block":"text"}]""", """
			{"block":"choice","multiple":true}""");

	private static final String CONTENT = "[{\"text\":\"Q\"}]";
	private static final String OPTIONS = "{\"options\":[{\"id\":\"a\",\"text\":\"A\"},{\"id\":\"b\",\"text\":\"B\"}]}";
	private static final String CORRECT = "{\"correct\":[\"a\"]}";

	@Test
	void valuesWithoutFaultsAreStoredWithOnlyTheKnownFields() {
		var errors = new ArrayList<FieldError>();
		QuestionValues stored = types.check(MULTIPLE, values("""
				[{"text":" Q ","x":1}]""", """
				{"options":[{"id":"a","text":"A","x":1},{"id":"b","text":"B"}],"x":1}""", """
				{"correct":["b","a"],"x":1}"""), errors);

		assertThat(errors).isEmpty();
		assertThat(stored).isEqualTo(values("[{\"text\":\" Q \"}]", OPTIONS, "{\"correct\":[\"b\",\"a\"]}"));
	}

	@Test
	void optionsOfTheTypeAreNotPartOfTheQuestion() {
		var errors = new ArrayList<FieldError>();
		QuestionValues stored = types.check(TRUE_OR_FALSE,
				values(CONTENT, "{\"options\":5}", "{\"correct\":[\"false\"]}"), errors);

		assertThat(errors).isEmpty();
		assertThat(stored.input()).isEqualTo(json("{}"));
	}

	@Test
	void textHasALimitOf300CharactersCountedAsJavaDoes() {
		assertThat(faults(MULTIPLE, "[{\"text\":\"" + "x".repeat(300) + "\"}]", OPTIONS, CORRECT)).isEmpty();
		assertThat(faults(MULTIPLE, "[{\"text\":\"" + "x".repeat(301) + "\"}]", OPTIONS, CORRECT))
				.containsExactly("/content/0/text too_long {max=300}");
		// An emoji is two characters.
		assertThat(faults(MULTIPLE, "[{\"text\":\"" + "\uD83D\uDE00".repeat(150) + "\"}]", OPTIONS, CORRECT))
				.isEmpty();
		assertThat(faults(MULTIPLE, "[{\"text\":\"" + "\uD83D\uDE00".repeat(150) + "x\"}]", OPTIONS, CORRECT))
				.containsExactly("/content/0/text too_long {max=300}");
	}

	@ParameterizedTest
	@ValueSource(strings = { "{}", "{\"text\":null}", "{\"text\":\"\"}", "{\"text\":\" \\n\\t\\u00a0\"}" })
	void textIsRequired(String value) {
		assertThat(faults(MULTIPLE, "[" + value + "]", OPTIONS, CORRECT))
				.containsExactly("/content/0/text required {}");
	}

	@ParameterizedTest
	@ValueSource(strings = { "a\\u0000b", "a\\ud800b", "a\\udc00", "\\udc00\\ud800" })
	void textThatCannotBeStoredIsInvalid(String text) {
		assertThat(faults(MULTIPLE, "[{\"text\":\"" + text + "\"}]", OPTIONS, CORRECT))
				.containsExactly("/content/0/text invalid {}");
		assertThat(faults(MULTIPLE, CONTENT, options("a", "b").replace("\"B\"", "\"" + text + "\""), CORRECT))
				.containsExactly("/input/options/1/text invalid {}");
	}

	@Test
	void thereAreTwoToSixOptions() {
		assertThat(faults(MULTIPLE, CONTENT, options("a", "b"), CORRECT)).isEmpty();
		assertThat(faults(MULTIPLE, CONTENT, options("a"), CORRECT))
				.containsExactly("/input/options too_few {min=2}");
		assertThat(faults(MULTIPLE, CONTENT, options("a", "b", "c", "d", "e", "f"), CORRECT)).isEmpty();
		assertThat(faults(MULTIPLE, CONTENT, options("a", "b", "c", "d", "e", "f", "g"), CORRECT))
				.containsExactly("/input/options too_many {max=6}");
	}

	@Test
	void anOptionTextHasALimitOf100Characters() {
		assertThat(faults(MULTIPLE, CONTENT, options("a", "b").replace("\"B\"", "\"" + "x".repeat(100) + "\""),
				CORRECT)).isEmpty();
		assertThat(faults(MULTIPLE, CONTENT, options("a", "b").replace("\"B\"", "\"" + "x".repeat(101) + "\""),
				CORRECT)).containsExactly("/input/options/1/text too_long {max=100}");
	}

	@Test
	void anOptionIdIsOneTo36OfTheAllowedCharacters() {
		assertThat(faults(MULTIPLE, CONTENT, options("a", "x"), CORRECT)).isEmpty();
		assertThat(faults(MULTIPLE, CONTENT, options("a", "0-z".repeat(12)), CORRECT)).isEmpty();
		assertThat(faults(MULTIPLE, CONTENT, options("a", "x".repeat(37)), CORRECT))
				.containsExactly("/input/options/1/id invalid {}");
		for (String bad : new String[] { "A", "a b", "a_b", "å", "a\\n" }) {
			assertThat(faults(MULTIPLE, CONTENT, options("a", bad), CORRECT)).as(bad)
					.containsExactly("/input/options/1/id invalid {}");
		}
		assertThat(faults(MULTIPLE, CONTENT, options("a", ""), CORRECT))
				.containsExactly("/input/options/1/id required {}");
	}

	@Test
	void everyFaultOfTheOptionsIsListed() {
		assertThat(faults(MULTIPLE, CONTENT, """
				{"options":[{"id":"a","text":"A"},null,{"id":"a","text":""},{}]}""", CORRECT))
				.containsExactly("/input/options/1 required {}", "/input/options/2/id duplicate {}",
						"/input/options/2/text required {}", "/input/options/3/id required {}",
						"/input/options/3/text required {}");
	}

	@Test
	void thereIsAtLeastOneCorrectAnswerAndOnlyOneUnlessMultiple() {
		assertThat(faults(MULTIPLE, CONTENT, OPTIONS, "{\"correct\":[]}"))
				.containsExactly("/scoring/correct too_few {min=1}");
		assertThat(faults(MULTIPLE, CONTENT, OPTIONS, "{\"correct\":[\"a\",\"b\"]}")).isEmpty();
		assertThat(faults(SINGLE, CONTENT, OPTIONS, CORRECT)).isEmpty();
		assertThat(faults(SINGLE, CONTENT, OPTIONS, "{\"correct\":[\"a\",\"b\"]}"))
				.containsExactly("/scoring/correct too_many {max=1}");
	}

	@Test
	void correctAnswersAreDistinctOptions() {
		assertThat(faults(MULTIPLE, CONTENT, OPTIONS, "{\"correct\":[\"a\",\"c\",\"a\",null,\"\"]}"))
				.containsExactly("/scoring/correct/1 unknown {}", "/scoring/correct/2 duplicate {}",
						"/scoring/correct/3 required {}", "/scoring/correct/4 required {}");
		assertThat(faults(TRUE_OR_FALSE, CONTENT, "{}", "{\"correct\":[\"a\"]}"))
				.containsExactly("/scoring/correct/0 unknown {}");
		assertThat(faults(MULTIPLE, CONTENT, "{}", "{\"correct\":[\"zz\"]}"))
				.containsExactly("/input/options required {}");
	}

	@Test
	void theContentHasAsManyValuesAsTheType() {
		assertThat(faults(TWO_TEXTS, "[{\"text\":\"1\"},{\"text\":\"2\"}]", OPTIONS, CORRECT)).isEmpty();
		assertThat(faults(TWO_TEXTS, "[{}]", OPTIONS, CORRECT))
				.containsExactly("/content too_few {min=2}", "/content/0/text required {}");
		assertThat(faults(TWO_TEXTS, "[{\"text\":\"1\"},null,7]", OPTIONS, CORRECT))
				.containsExactly("/content too_many {max=2}");
	}

	@Test
	void theElementsOfAListOverItsLimitAreNotChecked() {
		String nulls = "[" + "null,".repeat(999) + "null]";

		assertThat(faults(MULTIPLE, nulls, "{\"options\":" + nulls + "}", "{\"correct\":" + nulls + "}"))
				.containsExactly("/content too_many {max=1}", "/input/options too_many {max=6}",
						"/scoring/correct too_many {max=6}");
		assertThat(faults(SINGLE, CONTENT, OPTIONS, "{\"correct\":" + nulls + "}"))
				.containsExactly("/scoring/correct too_many {max=1}");
	}

	@Test
	void thereAreAtMostSixCorrectAnswers() {
		String six = options("a", "b", "c", "d", "e", "f");

		assertThat(faults(MULTIPLE, CONTENT, six, "{\"correct\":[\"a\",\"b\",\"c\",\"d\",\"e\",\"f\"]}"))
				.isEmpty();
		assertThat(faults(MULTIPLE, CONTENT, six,
				"{\"correct\":[\"a\",\"b\",\"c\",\"d\",\"e\",\"f\",\"g\"]}"))
				.containsExactly("/scoring/correct too_many {max=6}");
	}

	@Test
	void withoutATypeTheContentHasAtMostTenValues() {
		assertThat(faults(null, "[" + "null,".repeat(9) + "null]", "{}", "{}")).hasSize(10)
				.allMatch(fault -> fault.endsWith("required {}"));
		assertThat(faults(null, "[" + "null,".repeat(10) + "null]", "{}", "{}"))
				.containsExactly("/content too_many {max=10}");
	}

	@ParameterizedTest
	@ValueSource(strings = { "{\"id\":\"a\",\"text\":\"A\"},{\"text\":\"B\"}", "{\"id\":\"a\",\"text\":\"A\"},null",
			"{\"id\":\" \",\"text\":\"A\"},{\"id\":\"b\",\"text\":\"B\"}" })
	void correctAnswersAreNotLookedUpWhenAnOptionLacksItsId(String options) {
		assertThat(faults(MULTIPLE, CONTENT, "{\"options\":[" + options + "]}", "{\"correct\":[\"zz\"]}"))
				.isNotEmpty()
				.allMatch(fault -> fault.startsWith("/input/options/"));
	}

	@ParameterizedTest
	@ValueSource(strings = { "{\"block\":\"choice\"}", "{\"block\":\"choice\",\"multiple\":null}",
			"{\"block\":\"choice\",\"multiple\":\"yes\"}",
			"{\"block\":\"choice\",\"multiple\":true,\"options\":5}",
			"{\"block\":\"choice\",\"multiple\":true,\"options\":[]}",
			"{\"block\":\"choice\",\"multiple\":true,\"options\":[null,null]}" })
	void brokenSettingsOfAStoredTypeAreNotTheFaultOfTheClient(String settings) {
		QuestionType broken = type("[{\"block\":\"text\"}]", settings);

		assertThatThrownBy(() -> types.check(broken, values(CONTENT, OPTIONS, CORRECT), new ArrayList<>()))
				.isInstanceOf(IllegalStateException.class);
	}

	@Test
	void everyPartIsRequired() {
		assertThat(faults(MULTIPLE, null, null, null)).containsExactly("/content required {}",
				"/input required {}", "/scoring required {}");
		assertThat(faults(TRUE_OR_FALSE, "[null]", "null", "{}")).containsExactly("/content/0 required {}",
				"/input required {}", "/scoring/correct required {}");
	}

	@Test
	void withoutATypeOnlyThePresenceOfThePartsIsChecked() {
		assertThat(faults(null, "[null,7]", null, "null"))
				.containsExactly("/content/0 required {}", "/input required {}", "/scoring required {}");
		assertThat(faults(null, "[]", "5", "5")).isEmpty();
	}

	@ParameterizedTest
	@ValueSource(strings = { "5", "[]", "\"x\"", "{\"options\":5}", "{\"options\":{}}", "{\"options\":[5]}",
			"{\"options\":[{\"id\":{}}]}" })
	void aWrongJsonTypeWinsOverOtherFaults(String input) {
		var errors = new ArrayList<FieldError>();

		assertThatThrownBy(() -> types.check(MULTIPLE, values("[{}]", input, "{}"), errors))
				.isInstanceOf(ApiException.class)
				.hasMessage("malformed_request");
	}

	private List<String> faults(QuestionType type, String content, String input, String scoring) {
		var errors = new ArrayList<FieldError>();
		QuestionValues stored = types.check(type, values(content, input, scoring), errors);
		assertThat(stored == null).isEqualTo(type == null || !errors.isEmpty());
		return errors.stream().map(e -> e.pointer() + " " + e.code() + " " + e.params()).toList();
	}

	private static String options(String... ids) {
		return IntStream.range(0, ids.length)
				.mapToObj(i -> "{\"id\":\"%s\",\"text\":\"%s\"}".formatted(ids[i], i == 1 ? "B" : "O" + i))
				.collect(Collectors.joining(",", "{\"options\":[", "]}"));
	}

	private static JsonNode json(String text) {
		return text == null ? null : JSON.readTree(text);
	}

	private static QuestionValues values(String content, String input, String scoring) {
		return new QuestionValues(content == null ? null : json(content).valueStream().toList(), json(input),
				json(scoring));
	}

	private static QuestionType type(String content, String input) {
		return new QuestionType(UUID.randomUUID(), "test", json(content).valueStream().toList(), json(input),
				json("{\"block\":\"choice-match\"}"));
	}
}
