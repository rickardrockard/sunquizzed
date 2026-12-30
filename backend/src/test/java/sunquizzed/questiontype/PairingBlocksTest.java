package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import sunquizzed.error.ApiException;
import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The checks, verdicts and counts of pairing (ADR 0019), without a database. */
class PairingBlocksTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final QuestionType TYPE = new QuestionType(UUID.randomUUID(), "Pairing",
			List.of(json("{\"block\":\"text\"}")), json("{\"block\":\"pairing\"}"),
			json("{\"block\":\"pair-match\"}"));

	private static final String LEFT = "[{\"id\":\"l1\",\"text\":\"Norway\"},{\"id\":\"l2\",\"text\":\"Sweden\"},"
			+ "{\"id\":\"l3\",\"text\":\"Denmark\"}]";
	private static final String RIGHT = "[{\"id\":\"r3\",\"text\":\"Oslo\"},{\"id\":\"r1\",\"text\":\"Copenhagen\"},"
			+ "{\"id\":\"r2\",\"text\":\"Stockholm\"}]";
	private static final String PAIRS = "{\"pairs\":{\"l1\":\"r3\",\"l2\":\"r2\",\"l3\":\"r1\"}}";

	/** A question as it is played, with the block's name. */
	private static final JsonNode INPUT = json(
			"{\"block\":\"pairing\",\"left\":%s,\"right\":%s}".formatted(LEFT, RIGHT));
	private static final JsonNode SCORING = json(
			"{\"block\":\"pair-match\",\"pairs\":{\"l1\":\"r3\",\"l2\":\"r2\",\"l3\":\"r1\"}}");

	private final QuestionTypes types = TestQuestionTypes.create();

	private final List<FieldError> errors = new ArrayList<>();

	private static JsonNode json(String json) {
		return json == null ? null : JSON.readTree(json);
	}

	private QuestionValues check(String input, String scoring) {
		return types.check(TYPE, new QuestionValues(List.of(json("{\"text\":\"Capitals?\"}")), json(input),
				json(scoring)), errors);
	}

	private static String lists(String left, String right) {
		return "{\"left\":%s,\"right\":%s}".formatted(left, right);
	}

	private static String items(int count, String prefix) {
		return IntStream.range(0, count)
				.mapToObj(i -> "{\"id\":\"%s%d\",\"text\":\"%s %d\"}".formatted(prefix, i, prefix, i))
				.toList()
				.toString();
	}

	private static String pairs(int count) {
		return "{\"pairs\":{%s}}".formatted(String.join(",",
				IntStream.range(0, count).mapToObj(i -> "\"l%d\":\"r%d\"".formatted(i, i)).toList()));
	}

	@Test
	void theRightListIsStoredSortedById() {
		QuestionValues values = check(lists(LEFT, RIGHT), PAIRS);

		assertThat(errors).isEmpty();
		assertThat(values.input().path("left")).isEqualTo(json(LEFT));
		assertThat(values.input().path("right").valueStream().map(item -> item.path("id").asString()))
				.containsExactly("r1", "r2", "r3");
		assertThat(values.input().path("right").path(0).path("text").asString()).isEqualTo("Copenhagen");
		assertThat(values.scoring()).isEqualTo(json(PAIRS));
	}

	@ParameterizedTest
	@ValueSource(ints = { 2, 6 })
	void twoToSixPairsAreAllowed(int count) {
		check(lists(items(count, "l"), items(count, "r")), pairs(count));

		assertThat(errors).isEmpty();
	}

	@ParameterizedTest
	@CsvSource({ "1, too_few", "7, too_many" })
	void otherNumbersOfPairsAreNot(int count, String code) {
		check(lists(items(count, "l"), items(count, "r")), pairs(Math.min(count, 6)));

		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.contains(tuple("/input/left", code), tuple("/input/right", code));
	}

	@Test
	void theListsAreEquallyLong() {
		check(lists(items(3, "l"), items(2, "r")), pairs(2));

		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.contains(tuple("/input/right", "mismatch"));
	}

	@Test
	void textsAreOfOneToSixtyCharactersAndOncePerList() {
		check(lists("[{\"id\":\"a\",\"text\":\"%s\"},{\"id\":\"b\",\"text\":\"%s\"},{\"id\":\"c\",\"text\":\" \"}]"
				.formatted("x".repeat(60), "x".repeat(61)),
				"[{\"id\":\"d\",\"text\":\"New York\"},{\"id\":\"e\",\"text\":\"NEW  york \"},"
						+ "{\"id\":\"e\",\"text\":\"%s\"}]".formatted("x".repeat(60))), "{\"pairs\":{}}");

		// The same text may stand in both lists.
		assertThat(errors).filteredOn(error -> error.pointer().startsWith("/input"))
				.extracting(FieldError::pointer, FieldError::code)
				.containsExactly(tuple("/input/left/1/text", "too_long"), tuple("/input/left/2/text", "required"),
						tuple("/input/right/1/text", "duplicate"), tuple("/input/right/2/id", "duplicate"));
	}

	@Test
	void itemsNeedAWellFormedId() {
		check(lists("[null,{\"text\":\"A\"},{\"id\":\"B!\",\"text\":\"B\"}]", items(3, "r")), "{\"pairs\":{}}");

		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(tuple("/input/left/0", "required"), tuple("/input/left/1/id", "required"),
						tuple("/input/left/2/id", "invalid"));
	}

	@Test
	void missingPartsAreReported() {
		check(null, null);
		assertThat(errors).containsExactly(FieldError.required("/input"), FieldError.required("/scoring"));
		errors.clear();

		check("{}", "{}");
		assertThat(errors).containsExactly(FieldError.required("/input/left"), FieldError.required("/input/right"),
				FieldError.required("/scoring/pairs"));
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', value = {
			"{};;too_few",
			"{\"l1\":\"r1\",\"l2\":\"r2\"};;too_few",
			"{\"l1\":\"r1\",\"l2\":\"r2\",\"l3\":\"r3\",\"l4\":\"r1\"};;too_many",
			"{\"l1\":\"r1\",\"l2\":\"r2\",\"l4\":\"r3\"};/l4;unknown",
			"{\"l1\":\"r1\",\"l2\":\"r2\",\"a/~b\":\"r3\"};;invalid",
			"{\"l1\":\"r1\",\"l2\":\"r2\",\"l3\":\"r4\"};/l3;unknown",
			"{\"l1\":\"r1\",\"l2\":\"r2\",\"l3\":\"r2\"};/l3;duplicate",
			"{\"l1\":\"r1\",\"l2\":\"r2\",\"l3\":null};/l3;required" })
	void thePairsOfASolutionAndOfAnAnswerHoldEveryItemOnce(String pairs, String below, String code) {
		String at = below == null ? "" : below;
		check(lists(LEFT, RIGHT), "{\"pairs\":%s}".formatted(pairs));
		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(tuple("/scoring/pairs" + at, code));
		errors.clear();

		assertThat(types.checkAnswer(INPUT, json("{\"pairs\":%s}".formatted(pairs)), errors)).isNull();
		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(tuple("/answer/pairs" + at, code));
	}

	@Test
	void aMissingAnswerIsRefused() {
		types.checkAnswer(INPUT, null, errors);
		types.checkAnswer(INPUT, json("{}"), errors);

		assertThat(errors).containsExactly(FieldError.required("/answer"), FieldError.required("/answer/pairs"));
	}

	@ParameterizedTest
	// Numbers as texts are refused by the application's mapper: see PairingTest.
	@ValueSource(strings = { "{\"pairs\":[]}", "{\"pairs\":\"r1\"}", "{\"pairs\":{\"l1\":[\"r1\"]}}" })
	void aWrongJsonTypeIsMalformed(String answer) {
		assertThatThrownBy(() -> types.checkAnswer(INPUT, json(answer), errors)).isInstanceOf(ApiException.class);
		assertThatThrownBy(() -> check(lists(LEFT, RIGHT), answer)).isInstanceOf(ApiException.class);
	}

	private Answer answer(String pairs) {
		JsonNode value = types.checkAnswer(INPUT, json("{\"pairs\":%s}".formatted(pairs)), errors);
		assertThat(errors).isEmpty();
		return new Answer(value, Duration.ZERO, 0, null);
	}

	@Test
	void onlyAllPairsRightScoresAndEachPairIsCounted() {
		var right = answer("{\"l3\":\"r1\",\"l1\":\"r3\",\"l2\":\"r2\"}");
		var oneRight = answer("{\"l1\":\"r3\",\"l2\":\"r1\",\"l3\":\"r2\"}");
		var noneRight = answer("{\"l1\":\"r1\",\"l2\":\"r3\",\"l3\":\"r2\"}");

		assertThat(types.judge(INPUT, SCORING, List.of(right, oneRight, noneRight))).extracting(Verdict::share)
				.containsExactly(1.0, 0.0, 0.0);
		assertThat(types.counts(INPUT, SCORING, List.of(right.value(), oneRight.value(), noneRight.value())))
				.containsExactly(java.util.Map.entry("l1", 2), java.util.Map.entry("l2", 1),
						java.util.Map.entry("l3", 1));
		assertThat(types.counts(INPUT, SCORING, List.of()).values()).containsExactly(0, 0, 0);
	}

	@Test
	void aHostsTypeGetsPairMatch() {
		String blocks = types.blocksOf(List.of(json("{\"block\":\"text\"}")),
				json("{\"block\":\"pairing\",\"multiple\":true}"), errors);

		assertThat(json(blocks)).isEqualTo(json("""
				{"content":[{"block":"text"}],"input":{"block":"pairing"},"scoring":{"block":"pair-match"}}"""));
	}
}
