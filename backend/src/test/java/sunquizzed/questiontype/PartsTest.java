package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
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

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Questions with several parts (ADR 0029), and typing. */
class PartsTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	/** A plain field, a number and a list, each its own ask, and minus. */
	private static final String DESIGN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"},
			  {"id":"n","block":"field","number":true,"unit":"metres"},
			  {"id":"l","block":"field","list":["Oslo","Bergen","Moss"]}]}]],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}},
			   {"id":"k2","do":"type","blocks":["n"],"right":{"value":2097,"full":0,"none":1000}},
			   {"id":"k3","do":"type","blocks":["l"],"right":{"items":["Bergen"]}}],
			 "minus":{"wrong":10,"missed":5}}""";

	private final QuestionTypes types = TestQuestionTypes.create();
	private final Asks asks = types.asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	@ParameterizedTest(name = "{0}")
	@CsvSource(delimiter = ';', value = {
			// right, wrong, missed, sum of shares, maxPoints, minus wrong, minus missed, points
			"all of 46;                  46;  0;  0; 46;    100; 10; 5; 4600",
			"some of each;               30; 10;  6; 30;    100; 10; 5; 2870",
			"never below 0;               1; 40;  5;  1;    100; 10; 5; 0",
			"all missed;                  0;  0; 46;  0;    100; 10; 5; 0",
			"three thirds;                3;  0;  0; 0.3333333333333333+0.3333333333333333+0.3333333333333333; 100; 0; 0; 100",
			"two thirds are rounded down; 2;  0;  1; 0.3333333333333333+0.3333333333333333; 100; 0; 0; 66",
			"1 point, all right;          2;  0;  0; 1+1;   1;   0; 0; 2",
			"1 point, not quite;          1;  0;  0; 0.999; 1;   0; 0; 0",
			"1 point and minus;           2;  1;  0; 2;     1;   1; 0; 1" })
	void theParts(String what, int right, int wrong, int missed, String shares, int max, int minusWrong,
			int minusMissed, int points) {
		double sum = List.of(shares.split("\\+")).stream().mapToDouble(Double::parseDouble).sum();
		var minus = json("{\"wrong\":%d,\"missed\":%d}".formatted(minusWrong, minusMissed));

		assertThat(types.points(max, new Tally(right, wrong, missed, sum), minus)).isEqualTo(points);
	}

	private JsonNode answer(String answer) {
		JsonNode kept = asks.checkAnswer(json(DESIGN), json(answer), errors);
		assertThat(errors).isEmpty();
		return kept;
	}

	private Verdict judged(String answer, Map<String, Boolean> rulings) {
		return asks.judge(json(DESIGN), List.of(new Answer(answer(answer), Duration.ZERO, 0, null)), rulings)
				.getFirst();
	}

	@Test
	void eachPartIsRightWrongOrMissedAndAFreeTextWaitsForTheHost() {
		assertThat(asks.check(json(DESIGN), errors)).isNotNull();
		assertThat(asks.parts(json(DESIGN))).isEqualTo(3);
		assertThat(judged("{\"k1\":\" oslo \",\"k2\":1597}", Map.of()))
				.isEqualTo(new Verdict(0.5, new Tally(2, 0, 1, 1.5)));
		assertThat(judged("{\"k2\":0,\"k3\":\"Moss\"}", Map.of())).isEqualTo(new Verdict(0.0, new Tally(0, 2, 1, 0)));

		assertThat(judged("{\"k1\":\"Olso\",\"k3\":\"Bergen\"}", Map.of())).isEqualTo(new Verdict(null));
		assertThat(judged("{\"k1\":\"Olso\",\"k3\":\"Bergen\"}", Map.of("k1:olso", true)))
				.isEqualTo(new Verdict(2 / 3.0, new Tally(2, 0, 1, 2)));
		assertThat(asks.keys(json(DESIGN), answer("{\"k1\":\"OLSO\",\"k3\":\"Moss\"}"))).containsExactly("k1:olso");
		assertThat(asks.solution(json(DESIGN), Map.of("k1:olso", "Olso"), Map.of("k1:olso", true, "k1:oslo", false))
				.at("/k1/texts")).isEqualTo(json("[\"Olso\"]"));
	}

	@Test
	void anAnswerThatIsTheSameIsToldFromAnother() {
		JsonNode first = answer("{\"k1\":\"Olso\",\"k2\":5}");

		assertThat(asks.same(json(DESIGN), first, answer("{\"k2\":5.0,\"k1\":\"OLSO\"}"))).isTrue();
		assertThat(asks.same(json(DESIGN), first, answer("{\"k1\":\"Olso\",\"k2\":6}"))).isFalse();
		assertThat(asks.same(json(DESIGN), first, answer("{\"k1\":\"Olso\"}"))).isFalse();
		// As it is read back after a restart.
		assertThat(json(first.toString())).isEqualTo(first);
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"{};/answer;required",
			"{\"k4\":1};/answer/k4;unknown",
			"{\"k1\":\" \"};/answer/k1;required",
			"{\"k2\":\"5\"};/answer/k2;invalid",
			"{\"k2\":1.0000001};/answer/k2;invalid",
			"{\"k2\":2e12};/answer/k2;out_of_range",
			"{\"k3\":\"oslo\"};/answer/k3;unknown" })
	void anAnswerThatDoesNotFitIsRefused(String answer, String pointer, String code) {
		assertThat(asks.checkAnswer(json(DESIGN), json(answer), errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).containsExactly(tuple(pointer, code));
	}

	@Test
	void aNumberOfHundredsOfDigitsIsOutOfRange() {
		String huge = "1" + "0".repeat(400);

		asks.checkAnswer(json(DESIGN), json("{\"k2\":" + huge + "}"), errors);
		asks.check(json(DESIGN.replace("2097", huge)), errors);
		asks.check(json(DESIGN.replace("\"wrong\":10", "\"wrong\":" + huge)), errors);
		new PinAsk(new Outlines()).checkAnswer(null, Map.of(), json("{\"lat\":" + huge + ",\"lon\":0}"), "/a", errors);

		assertThat(errors).extracting(FieldError::code).containsOnly("out_of_range").hasSize(4);
	}

	/** Each a change of the design: what is replaced, by what, and the only fault. */
	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"\"number\":true,;;/design/rows/0/0/blocks/1/unit;invalid",
			"\"metres\";\"123456789012345678901\";/design/rows/0/0/blocks/1/unit;too_long",
			"\"Moss\"];\"oslo\"];/design/rows/0/0/blocks/2/list/2;duplicate",
			"[\"Oslo\",\"Bergen\",\"Moss\"];[\"Bergen\"];/design/rows/0/0/blocks/2/list;too_few",
			"[\"Oslo\",\"Bergen\",\"Moss\"];\"cities\";/design/rows/0/0/blocks/2/list;unknown",
			"[\"Oslo\",\"Bergen\",\"Moss\"];\"regions/ZZ\";/design/rows/0/0/blocks/2/list;unknown",
			"[\"Oslo\",\"Bergen\",\"Moss\"];\"countries\";/design/asks/2/right/items/0;unknown",
			"[\"Oslo\",\"Bergen\",\"Moss\"];\"places\";/design/asks/2/right/items/0;unknown",
			"[\"Bergen\"]};[\"Bergen\",\"Bergen\"]};/design/asks/2/right/items/1;duplicate",
			"{\"texts\":[\"Oslo\"]};{\"value\":1};/design/asks/0/right/value;unknown",
			"{\"texts\":[\"Oslo\"]};{\"texts\":[]};/design/asks/0/right/texts;too_few",
			"\"full\":0;\"full\":-1;/design/asks/1/right/full;out_of_range",
			"\"none\":1000;\"none\":-1;/design/asks/1/right/none;out_of_range",
			"\"blocks\":[\"n\"];\"blocks\":[\"f\"];/design/asks/1/blocks/0;duplicate",
			"\"wrong\":10;\"wrong\":2001;/design/minus/wrong;out_of_range",
			"\"missed\":5;\"missed\":5,\"other\":1;/design/minus/other;unknown" })
	void aFaultInADesignIsNamedWhereItIs(String from, String to, String pointer, String code) {
		assertThat(DESIGN).contains(from);

		asks.check(json(DESIGN.replace(from, to == null ? "" : to)), errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).contains(tuple(pointer, code));
	}

	@Test
	void aFieldIsInAnAskAndAListOfTheMapIsCheckedInItsFiles() {
		String alone = DESIGN.replace("{\"id\":\"f\",\"block\":\"field\"},", "{\"id\":\"f\",\"block\":\"field\"},"
				+ "{\"id\":\"x\",\"block\":\"field\"},");
		asks.check(json(alone), errors);
		assertThat(errors).containsExactly(FieldError.invalid("/design/rows/0/0/blocks/1"));

		errors.clear();
		var outlines = new Outlines(file -> file.equals("places.json")
				? new java.io.ByteArrayInputStream("[[\"Oslo\",\"Oslo\",\"NO\",10.7,59.9,1,1,\"p1\"]]".getBytes())
				: PartsTest.class.getResourceAsStream("/map/" + file));
		assertThat(outlines.hasPlace("p1")).isTrue();
		assertThat(outlines.hasPlace("p2")).isFalse();
		for (var list : List.of(List.of("countries", "SE"), List.of("regions/SE", "SE-M"))) {
			asks.check(json(DESIGN.replace("[\"Oslo\",\"Bergen\",\"Moss\"]", "\"" + list.get(0) + "\"")
					.replace("[\"Bergen\"]", "[\"" + list.get(1) + "\"]")), errors);
		}
		assertThat(errors).isEmpty();
	}

	@Test
	void aLayoutKeepsFieldsAndMinusAndNothingRight() {
		String layout = DESIGN.replaceAll(",\"right\":\\{[^}]*\\}", "");

		var stored = asks.layout(json(layout), errors);

		assertThat(errors).isEmpty();
		assertThat(json(stored.design()).at("/rows/0/0/blocks/1"))
				.isEqualTo(json("{\"id\":\"b2\",\"block\":\"field\",\"number\":true,\"unit\":\"metres\"}"));
		assertThat(json(stored.design()).path("minus")).isEqualTo(json("{\"wrong\":10,\"missed\":5}"));
	}

	@ParameterizedTest
	@CsvSource({ "best", "''" })
	void anAskThatIsNotKnownIsAFaultWhateverItsBlocksAre(String kind) {
		String design = DESIGN.replace("\"id\":\"k1\",\"do\":\"type\",\"blocks\":[\"f\"]",
				"\"id\":\"k1\",\"do\":\"%s\",\"blocks\":{\"a\":1}".formatted(kind));

		asks.check(json(design), errors);

		assertThat(errors).extracting(FieldError::pointer).contains("/design/asks/0/do");
	}

	@Test
	void aFieldThatIsNullIsNotStored() {
		JsonNode stored = asks.check(json(DESIGN.replace("\"minus\":{\"wrong\":10,\"missed\":5}", "\"minus\":null")
				.replace("\"unit\":\"metres\"", "\"unit\":null,\"list\":null")), errors);

		assertThat(errors).isEmpty();
		assertThat(stored.toString()).doesNotContain("null", "minus");
	}

	@Test
	void atMost250Parts() {
		AskKind many = new ClickAsk() {
			@Override
			public void check(tools.jackson.databind.node.ObjectNode ask, String pointer, Map<String, JsonNode> blocks,
					boolean type, List<FieldError> found) {
			}

			@Override
			public int partCount(JsonNode ask, Map<String, JsonNode> blocks) {
				return 126;
			}
		};
		var two = new Asks(JSON, Map.of("text", new TextBlock()), List.of(many));
		String blocks = IntStream.range(0, 2).mapToObj(i -> "{\"id\":\"b" + i + "\",\"block\":\"text\",\"text\":\"T\"}")
				.collect(Collectors.joining(","));
		String design = "{\"rows\":[[{\"id\":\"a\",\"blocks\":[" + blocks + "]}]],\"asks\":["
				+ "{\"id\":\"k1\",\"do\":\"click\",\"blocks\":[\"b0\"]},{\"id\":\"k2\",\"do\":\"click\",\"blocks\":[\"b1\"]}]}";

		two.check(json(design), errors);

		assertThat(errors).containsExactly(FieldError.tooMany("/design/asks", 250));
	}
}
