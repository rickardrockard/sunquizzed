package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Placing on a scale. */
class ScaleTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	/** The things stand in the right order in the design, and their ids do not. */
	private static final String DESIGN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"scale","min":1900,"max":2000,"unit":""},
			  {"id":"t3","block":"text","text":"Moon"},{"id":"t1","block":"text","text":"Wall"},
			  {"id":"t2","block":"text","text":"Euro"}]}]],
			 "asks":[{"id":"k1","do":"place","blocks":["t3","t1","t2"],"on":"s","rule":"near",
			   "right":{"values":{"t3":1969,"t1":1989,"t2":1999},"full":0,"none":20}}]}""";

	private static final String ORDER = DESIGN.replace("\"rule\":\"near\"", "\"rule\":\"order\"")
			.replace(",\"full\":0,\"none\":20", "");

	private final Asks asks = TestQuestionTypes.create().asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	/** The share of each thing, {@code -} where it was not placed. */
	private String judged(String design, String placed) {
		JsonNode checked = asks.check(json(design), errors);
		assertThat(errors).isEmpty();
		JsonNode answer = asks.checkAnswer(checked, json("{\"k1\":" + placed + "}"), errors);
		assertThat(errors).isEmpty();
		var content = checked.at("/rows/0/0/blocks")
				.valueStream()
				.collect(Collectors.toMap(block -> block.path("id").asString(), Function.identity()));
		return new PlaceAsk().parts(checked.at("/asks/0"), content, answer.path("k1"), null)
				.stream()
				.map(part -> part.filled() ? String.valueOf(part.share()) : "-")
				.collect(Collectors.joining(" "));
	}

	@Test
	void nearIsByHowFarOffAndWhatIsNotPlacedIsMissed() {
		assertThat(judged(DESIGN, "{\"t3\":1969,\"t1\":1979}")).isEqualTo("1.0 0.5 -");
	}

	@Test
	void onAGrowingScaleTheDistanceIsInPercent() {
		String growing = """
				{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"scale","min":1,"max":1000,"growing":true},
				  {"id":"t3","block":"text","text":"A"},{"id":"t1","block":"text","text":"B"}]}]],
				 "asks":[{"id":"k1","do":"place","blocks":["t3","t1"],"on":"s","rule":"near",
				   "right":{"values":{"t3":100,"t1":100},"full":0,"none":200}}]}""";

		// Twice and half as much are both 100 percent off.
		assertThat(judged(growing, "{\"t3\":200,\"t1\":50}")).isEqualTo("0.5 0.5");
	}

	@Test
	void exactlyAtTheLimitOfAGrowingScaleIsRight() {
		String growing = """
				{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"scale","min":1,"max":1000,"growing":true},
				  {"id":"t3","block":"text","text":"A"}]}]],
				 "asks":[{"id":"k1","do":"place","blocks":["t3"],"on":"s","rule":"near",
				   "right":{"values":{"t3":100},"full":10,"none":10}}]}""";

		assertThat(judged(growing, "{\"t3\":110}")).isEqualTo("1.0");
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"{\"t3\":1900,\"t1\":1901,\"t2\":1902};1.0 1.0 1.0",
			// One moved is one wrong.
			"{\"t3\":1999,\"t1\":1950,\"t2\":1960};0.0 1.0 1.0",
			"{\"t3\":1950,\"t1\":1950,\"t2\":1950};1.0 1.0 1.0" })
	void orderTakesTheLongestRun(String placed, String shares) {
		assertThat(judged(ORDER, placed)).isEqualTo(shares);
	}

	@Test
	void inOrderTooOneThatIsNotPlacedIsMissed() {
		assertThat(judged(ORDER, "{\"t3\":1960,\"t2\":1950}").split(" ")).containsExactlyInAnyOrder("-", "1.0", "0.0");
	}

	@Test
	void equalValuesMayStandEitherWayAndWordsHaveOnlyOrder() {
		String words = ORDER.replace("\"min\":1900,\"max\":2000,\"unit\":\"\"", "\"low\":\"few\",\"high\":\"many\"")
				.replace("\"t3\":1969,\"t1\":1989", "\"t3\":1,\"t1\":1").replace("\"t2\":1999", "\"t2\":2");

		assertThat(judged(words, "{\"t3\":0.5,\"t1\":0.1,\"t2\":0.9}")).isEqualTo("1.0 1.0 1.0");
		assertThat(judged(words, "{\"t3\":0.1,\"t1\":0.5,\"t2\":0.9}")).isEqualTo("1.0 1.0 1.0");
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"{\"k1\":{}};/answer;required",
			"{\"k1\":{\"s\":1950}};/answer/k1/s;unknown",
			"{\"k1\":{\"t3\":1899}};/answer/k1/t3;out_of_range",
			"{\"k1\":{\"t3\":\"1950\"}};/answer/k1/t3;invalid" })
	void anAnswerThatDoesNotFitIsRefused(String answer, String pointer, String code) {
		assertThat(asks.checkAnswer(json(DESIGN), json(answer), errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).contains(tuple(pointer, code));
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"\"max\":2000;\"max\":1900;/design/rows/0/0/blocks/0/max;invalid",
			"\"min\":1900,;``;/design/rows/0/0/blocks/0/min;required",
			"\"unit\":\"\";\"growing\":true,\"low\":\"a\",\"high\":\"b\";/design/rows/0/0/blocks/0/growing;invalid",
			"\"min\":1900,\"max\":2000;\"min\":0,\"max\":2000,\"growing\":true;/design/rows/0/0/blocks/0/min;invalid",
			"\"min\":1900,\"max\":2000;\"low\":\"a\",\"high\":\"b\";/design/asks/0/rule;invalid",
			"\"rule\":\"near\";\"rule\":\"best\";/design/asks/0/rule;unknown",
			"\"rule\":\"near\";\"rule\":\"order\";/design/asks/0/right/full;unknown",
			"\"on\":\"s\";\"on\":\"t1\";/design/asks/0/on;invalid",
			"\"on\":\"s\";\"on\":\"x\";/design/asks/0/on;unknown",
			"[\"t3\",\"t1\",\"t2\"];[\"t3\",\"t1\",\"t2\",\"s\"];/design/asks/0/blocks/3;invalid",
			"[\"t3\",\"t1\",\"t2\"];[];/design/asks/0/blocks;too_few",
			"\"t2\":1999;\"t2\":2001;/design/asks/0/right/values/t2;out_of_range",
			",\"t2\":1999;``;/design/asks/0/right/values/t2;required",
			"\"none\":20;\"none\":-1;/design/asks/0/right/none;out_of_range" })
	void aFaultInADesignIsNamedWhereItIs(String from, String to, String pointer, String code) {
		assertThat(DESIGN).contains(from);

		asks.check(json(DESIGN.replace(from, to)), errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).contains(tuple(pointer, code));
	}

	@Test
	void aScaleIsInOneAsk() {
		String two = DESIGN
				.replace("\"asks\":[", "\"asks\":[{\"id\":\"k2\",\"do\":\"place\",\"blocks\":[\"t9\"],"
						+ "\"on\":\"s\",\"rule\":\"order\"},")
				.replace("{\"id\":\"t2\"", "{\"id\":\"t9\",\"block\":\"text\",\"text\":\"X\"},{\"id\":\"t2\"");

		asks.check(json(two), errors);
		assertThat(errors).contains(FieldError.duplicate("/design/asks/1/on"));

		errors.clear();
		asks.check(json(DESIGN.replace("\"on\":\"s\",", "")), errors);
		assertThat(errors).extracting(FieldError::pointer).contains("/design/rows/0/0/blocks/0");
	}

	@Test
	void neitherOrderTellsWhatIsRightUntilTheQuestionIsClosed() {
		JsonNode open = asks.shown(json(DESIGN), false, false, 1);

		assertThat(open.at("/rows/0/0/blocks").valueStream().map(block -> block.path("id").asString()))
				.containsExactly("s", "t1", "t2", "t3");
		assertThat(open.at("/asks/0/blocks")).isEqualTo(json("[\"t1\",\"t2\",\"t3\"]"));
		assertThat(open.toString()).doesNotContain("right", "1969");
		assertThat(asks.shown(json(DESIGN), false, true, 1).at("/asks/0/blocks"))
				.isEqualTo(json("[\"t3\",\"t1\",\"t2\"]"));
		assertThat(asks.solution(json(DESIGN)).toString())
				.isEqualTo("{\"k1\":{\"t3\":1969,\"t1\":1989,\"t2\":1999}}");
	}

	@Test
	void aTypeKeepsTheScaleAndTheRule() {
		String layout = DESIGN.replace(",\n   \"right\":{\"values\":{\"t3\":1969,\"t1\":1989,\"t2\":1999},\"full\":0,\"none\":20}", "");

		var stored = asks.layout(json(layout), errors);

		assertThat(errors).isEmpty();
		assertThat(json(stored.design()).at("/asks/0"))
				.isEqualTo(json("{\"id\":\"k1\",\"do\":\"place\",\"blocks\":[\"b2\",\"b3\",\"b4\"],\"on\":\"b1\","
						+ "\"rule\":\"near\"}"));
	}

	private static final String YEARS = DESIGN.replace("\"min\":1900,\"max\":2000,\"unit\":\"\"",
			"\"min\":-5000,\"max\":2000,\"years\":true");

	@Test
	void yearsBeforeChristAndAFallingScaleAreJudgedAsAnyNumbers() {
		assertThat(judged(YEARS.replace("\"t3\":1969", "\"t3\":-30"), "{\"t3\":-40,\"t1\":1989}"))
				.isEqualTo("0.5 1.0 -");
		errors.clear();
		String falling = DESIGN.replace("\"unit\":\"\"", "\"falling\":true");
		assertThat(judged(falling, "{\"t3\":1969,\"t1\":1979}")).isEqualTo("1.0 0.5 -");
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"\"years\":true;\"years\":true,\"unit\":\"m\";/design/rows/0/0/blocks/0/unit;invalid",
			"\"years\":true;\"years\":true,\"growing\":true;/design/rows/0/0/blocks/0/growing;invalid",
			"\"years\":true;\"years\":true,\"falling\":true;/design/rows/0/0/blocks/0/falling;invalid",
			"-5000;-5000.5;/design/rows/0/0/blocks/0/min;invalid",
			"\"t3\":1969;\"t3\":-30.5;/design/asks/0/right/values/t3;invalid",
			"\"min\":-5000,\"max\":2000;\"low\":\"a\",\"high\":\"b\";/design/rows/0/0/blocks/0/years;invalid",
			"\"min\":-5000,\"max\":2000,\"years\":true;\"low\":\"a\",\"high\":\"b\",\"falling\":true;/design/rows/0/0/blocks/0/falling;invalid" })
	void aFaultInAScaleOfYearsIsNamedWhereItIs(String from, String to, String pointer, String code) {
		assertThat(YEARS).contains(from);

		asks.check(json(YEARS.replace(from, to)), errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).contains(tuple(pointer, code));
	}

	@Test
	void anAnswerOfPartOfAYearIsRefused() {
		assertThat(asks.checkAnswer(json(YEARS), json("{\"k1\":{\"t3\":-30.5}}"), errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer).contains("/answer/k1/t3");
	}

	@Test
	void aTypeAndWhatPlayersAreShownKeepFallingAndYears() {
		for (String field : List.of("falling", "years")) {
			String layout = DESIGN.replace("\"unit\":\"\"", "\"" + field + "\":true")
					.replace(",\n   \"right\":{\"values\":{\"t3\":1969,\"t1\":1989,\"t2\":1999},\"full\":0,\"none\":20}", "");

			var stored = asks.layout(json(layout), errors);

			assertThat(errors).isEmpty();
			assertThat(json(stored.design()).at("/rows/0/0/blocks/0/" + field).asBoolean()).isTrue();
			assertThat(asks.shown(json(layout), false, false, 1).at("/rows/0/0/blocks/0/" + field).asBoolean()).isTrue();
		}
	}
}
