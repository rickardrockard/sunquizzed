package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import sunquizzed.error.ApiException;
import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The checks, hiding, judging and layouts of designs, without a database. */
class DesignTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	/** A text, a picture, and three texts to pick among; "b3" and "b5" are right. */
	private static final String DESIGN = """
			{"rows":[
			  [{"id":"a1","blocks":[{"id":"b1","block":"text","text":"Which?"}]}],
			  [{"id":"a2","blocks":[{"id":"b2","block":"media","file":"f.jpg","width":1,"height":2}]},
			   {"id":"a3","blocks":[{"id":"b3","block":"text","text":"One"},{"id":"b4","block":"text","text":"Two"},
			     {"id":"b5","block":"text","text":"Three"}]}]],
			 "asks":[{"id":"k1","do":"click","blocks":["b3","b4","b5"],"pick":"%s","right":["b5","b3"]}]}""";

	private final Asks asks = TestQuestionTypes.create().asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	private static JsonNode design(String pick) {
		return json(DESIGN.formatted(pick));
	}

	@Test
	void aDesignIsStoredWithoutTheSizesThatTheServerSets() {
		JsonNode stored = asks.check(design("one"), errors);

		assertThat(errors).isEmpty();
		assertThat(stored).isEqualTo(json(DESIGN.formatted("one").replace(",\"width\":1,\"height\":2", "")));
		assertThat(asks.files(stored)).containsExactly(Map.entry("/design/rows/1/0/blocks/0/file", "f.jpg"));
		assertThat(asks.sized(stored, Map.of("/design/rows/1/0/blocks/0/file", new int[] { 16, 9 }))
				.at("/rows/1/0/blocks/0/width").asInt()).isEqualTo(16);
	}

	/** Each a change of the design above: what is replaced, by what, and the only fault. */
	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '\'', value = {
			"\"rows\":[;\"x\":1,\"rows\":[;/design/x;unknown",
			"\"id\":\"a1\",;\"id\":\"a1\",\"role\":1,;/design/rows/0/0/role;unknown",
			"\"id\":\"a1\",;;/design/rows/0/0/id;required",
			"\"a3\";\"A3\";/design/rows/1/1/id;invalid",
			"\"a3\";\"0123456789012345678901234567890123456\";/design/rows/1/1/id;invalid",
			"\"a3\";\"a2\";/design/rows/1/1/id;duplicate",
			"\"block\":\"text\",\"text\":\"Which?\";\"block\":\"sound\",\"text\":\"Which?\";/design/rows/0/0/blocks/0/block;unknown",
			"\"block\":\"text\",\"text\":\"Which?\";\"text\":\"Which?\";/design/rows/0/0/blocks/0/block;required",
			"\"Which?\";\" \";/design/rows/0/0/blocks/0/text;required",
			"\"text\":\"Which?\";\"text\":\"Which?\",\"file\":\"f.jpg\";/design/rows/0/0/blocks/0/file;unknown",
			"\"text\":\"Which?\";\"text\":\"Which?\",\"a/b\":1;/design/rows/0/0/blocks/0/a~1b;unknown",
			"\"file\":\"f.jpg\",;;/design/rows/1/0/blocks/0/file;required",
			"\"do\":\"click\";\"do\":\"drag\";/design/asks/0/do;unknown",
			"\"do\":\"click\",;;/design/asks/0/do;required",
			"\"do\":\"click\",;\"do\":\"click\",\"fit\":1,;/design/asks/0/fit;unknown",
			"\"id\":\"k1\";\"id\":\"b1\";/design/asks/0/id;duplicate",
			"[\"b3\",\"b4\",\"b5\"];[\"b3\"];/design/asks/0/blocks;too_few",
			"[\"b3\",\"b4\",\"b5\"];[\"b3\",\"b5\",\"nope\"];/design/asks/0/blocks/2;unknown",
			"[\"b3\",\"b4\",\"b5\"];[\"b3\",\"b5\",\"b3\"];/design/asks/0/blocks/2;duplicate",
			"\"pick\":\"one\",;;/design/asks/0/pick;required",
			"\"pick\":\"one\";\"pick\":\"two\";/design/asks/0/pick;unknown",
			"[\"b5\",\"b3\"];[];/design/asks/0/right;too_few",
			"[\"b5\",\"b3\"];[\"b1\"];/design/asks/0/right/0;unknown" })
	void aFaultIsNamedWhereItIs(String from, String to, String pointer, String code) {
		String design = DESIGN.formatted("one");
		assertThat(design).contains(from);

		assertThat(asks.check(json(design.replace(from, to == null ? "" : to)), errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).containsExactly(tuple(pointer, code));
	}

	private static String built(List<Integer> areasByRow, int blocksInFirst) {
		int[] next = { 0 };
		String rows = areasByRow.stream()
				.map(areas -> "[" + IntStream.range(0, areas).mapToObj(a -> {
					int area = next[0]++;
					return "{\"id\":\"a%d\",\"blocks\":[%s]}".formatted(area,
							IntStream.range(0, area == 0 ? blocksInFirst : 1)
									.mapToObj(b -> "{\"id\":\"b%d-%d\",\"block\":\"text\",\"text\":\"T\"}"
											.formatted(area, b))
									.collect(Collectors.joining(",")));
				}).collect(Collectors.joining(",")) + "]")
				.collect(Collectors.joining(","));
		return """
				{"rows":[%s],"asks":[{"id":"k","do":"click","blocks":["b0-0","b0-1"],"pick":"one","right":["b0-0"]}]}"""
				.formatted(rows);
	}

	@Test
	void theLimitsOfADesign() {
		assertThat(asks.check(json(built(List.of(3, 3, 2), 23)), errors)).isNotNull();

		assertThat(faults(built(List.of(3, 3, 3), 2))).containsExactly(FieldError.tooMany("/design/rows", 8));
		assertThat(faults(built(List.of(3, 3, 2), 24))).containsExactly(FieldError.tooMany("/design/rows", 30));
		assertThat(faults(built(List.of(4), 2))).containsExactly(FieldError.tooMany("/design/rows/0", 3));
		assertThat(faults("{\"rows\":[],\"asks\":[]}")).containsExactly(FieldError.tooFew("/design/rows", 1),
				FieldError.tooFew("/design/asks", 1));
		assertThat(faults("{}")).containsExactly(FieldError.required("/design/rows"),
				FieldError.required("/design/asks"));
		assertThat(faults(built(List.of(1), 13).replace("[\"b0-0\",\"b0-1\"]",
				IntStream.range(0, 13).mapToObj(i -> "\"b0-" + i + "\"").toList().toString())))
				.containsExactly(FieldError.tooMany("/design/asks/0/blocks", 12));
		assertThat(faults(DESIGN.formatted("one").replace("\"Which?\"", "\"" + "x".repeat(301) + "\"")))
				.containsExactly(FieldError.tooLong("/design/rows/0/0/blocks/0/text", 300));
		String two = DESIGN.formatted("one").replace("\"asks\":[", "\"asks\":[{\"id\":\"k0\"},");
		assertThat(faults(two)).containsExactly(FieldError.tooMany("/design/asks", 1));
		assertThat(faults(built(List.of(1), 0))).contains(FieldError.tooFew("/design/rows/0/0/blocks", 1));
	}

	private List<FieldError> faults(String design) {
		var found = new ArrayList<FieldError>();
		assertThat(asks.check(json(design), found)).isNull();
		return found;
	}

	@ParameterizedTest
	@ValueSource(strings = { "[]", "{\"rows\":{}}", "{\"rows\":[{}]}",
			"{\"rows\":[[{\"id\":\"a\",\"blocks\":[{\"id\":\"b\",\"block\":\"text\",\"text\":1}]}]]}" })
	void aWrongJsonTypeIsMalformed(String design) {
		assertThatThrownBy(() -> asks.check(json(design), errors)).isInstanceOf(ApiException.class);
	}

	@Test
	void whatIsRightIsNeverShownAndWhatIsAskedNotWhileItIsRead() {
		JsonNode open = asks.shown(design("one"), false, false);
		JsonNode reading = asks.shown(design("one"), true, false);

		assertThat(open.toString()).doesNotContain("right").contains("Three");
		assertThat(reading.toString()).doesNotContain("right", "One", "Two", "Three").contains("Which?", "f.jpg");
		assertThat(reading.at("/rows/1/1/blocks/0")).isEqualTo(json("{\"id\":\"b3\",\"block\":\"text\",\"hidden\":true}"));
		assertThat(asks.hidesAll(design("one"))).isFalse();

		String pictures = built(List.of(1), 2).replace("\"block\":\"text\",\"text\":\"T\"",
				"\"block\":\"media\",\"file\":\"s.jpg\",\"width\":4,\"height\":3");
		assertThat(asks.shown(json(pictures), true, false).at("/rows/0/0/blocks/0")).isEqualTo(
				json("{\"id\":\"b0-0\",\"block\":\"media\",\"width\":4,\"height\":3,\"hidden\":true}"));
		assertThat(asks.hidesAll(json(pictures))).isTrue();
	}

	private JsonNode answer(String pick, String answer) {
		return asks.checkAnswer(design(pick), json(answer), errors);
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', value = {
			"one;{\"k1\":[\"b3\"]};1", "one;{\"k1\":[\"b5\"]};1", "one;{\"k1\":[\"b4\"]};0",
			"many;{\"k1\":[\"b5\",\"b3\"]};1", "many;{\"k1\":[\"b3\"]};0", "many;{\"k1\":[\"b3\",\"b4\",\"b5\"]};0" })
	void anyRightOneOrExactlyThem(String pick, String answer, double share) {
		var value = new Answer(answer(pick, answer), Duration.ZERO, 0, null);

		assertThat(asks.judge(design(pick), List.of(value))).containsExactly(new Verdict(share));
	}

	@Test
	void withSeveralAsksTheLeastRightDecides() {
		AskKind given = new ClickAsk() {
			@Override
			public double share(JsonNode ask, JsonNode answer) {
				return answer.asDouble();
			}
		};
		var two = new Asks(JSON, Map.of(), List.of(given));
		var design = json("{\"asks\":[{\"id\":\"k1\",\"do\":\"click\"},{\"id\":\"k2\",\"do\":\"click\"}]}");
		var answer = new Answer(json("{\"k1\":0.8,\"k2\":0.3}"), Duration.ZERO, 0, null);

		assertThat(two.judge(design, List.of(answer))).containsExactly(new Verdict(0.3));
	}

	@Test
	void answersSolutionAndCountsAreInTheOrderOfTheDesign() {
		JsonNode both = answer("many", "{\"k1\":[\"b5\",\"b3\"]}");

		assertThat(both).isEqualTo(json("{\"k1\":[\"b3\",\"b5\"]}"));
		assertThat(asks.solution(design("many"))).isEqualTo(json("{\"k1\":[\"b3\",\"b5\"]}"));
		assertThat(asks.counts(design("many"), List.of(both, json("{\"k1\":[\"b3\"]}"))))
				.isEqualTo(Map.of("k1", Map.of("b3", 2, "b4", 0, "b5", 1)));
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', value = {
			"{};/answer/k1;required", "{\"k1\":[]};/answer/k1;too_few", "{\"k1\":[\"b3\",\"b4\"]};/answer/k1;too_many",
			"{\"k1\":[\"b1\"]};/answer/k1/0;unknown", "{\"k1\":[\"b3\"],\"k2\":[]};/answer/k2;unknown" })
	void anAnswerThatDoesNotFitIsRefused(String answer, String pointer, String code) {
		assertThat(answer("one", answer)).isNull();
		assertThat(errors).extracting(FieldError::pointer, FieldError::code).containsExactly(tuple(pointer, code));
	}

	@Test
	void anIdTwiceInAnAnswerIsRefused() {
		assertThat(answer("many", "{\"k1\":[\"b3\",\"b3\"]}")).isNull();
		assertThat(errors).containsExactly(FieldError.duplicate("/answer/k1/1"));
	}

	private Asks.Layout layout(String text, String... answers) {
		var blocks = IntStream.range(0, answers.length)
				.mapToObj(i -> "{\"id\":\"x%d\",\"block\":\"text\",\"text\":\"%s\"}".formatted(i, answers[i]))
				.collect(Collectors.joining(","));
		var ids = IntStream.range(0, answers.length).mapToObj(i -> "\"x" + i + "\"").toList();
		var found = new ArrayList<FieldError>();
		var layout = asks.layout(json("""
				{"rows":[[{"id":"q","blocks":[{"id":"t","block":"text","text":"%s"}]}],[{"id":"r","blocks":[%s]}]],
				 "asks":[{"id":"z","do":"click","blocks":%s,"pick":"one"}]}""".formatted(text, blocks, ids)), found);
		assertThat(found).isEmpty();
		return layout;
	}

	@Test
	void theNumberOfEmptyAnswersMakesNoOtherLayoutButAStoredTextDoes() {
		var two = layout("", "", "");
		var four = layout(" ", "", "", "", "");

		assertThat(four.key()).isEqualTo(two.key());
		assertThat(json(four.design()).at("/rows/1/0/blocks")).hasSize(4);
		assertThat(json(two.design())).isEqualTo(json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],
				  [{"id":"a2","blocks":[{"id":"b2","block":"text"},{"id":"b3","block":"text"}]}]],
				 "asks":[{"id":"k1","do":"click","blocks":["b2","b3"],"pick":"one"}]}"""));
		assertThat(layout("Who?", "", "").key()).isNotEqualTo(two.key());
		assertThat(layout("", "Yes", "No").key()).isNotEqualTo(two.key())
				.isNotEqualTo(layout("", "No", "Yes").key());
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', value = {
			"\"file\":\"f.jpg\";/design/rows/1/0/blocks/0/file", "\"width\":1;/design/rows/1/0/blocks/0/width",
			"\"height\":1;/design/rows/1/0/blocks/0/height" })
	void aLayoutHoldsNoFileAndNothingRight(String field, String pointer) {
		String layout = DESIGN.formatted("one").replace("\"file\":\"f.jpg\",\"width\":1,\"height\":2", field);

		assertThat(asks.layout(json(layout), errors)).isNull();

		assertThat(errors).containsExactly(FieldError.invalid(pointer),
				FieldError.invalid("/design/asks/0/right"));
	}
}
