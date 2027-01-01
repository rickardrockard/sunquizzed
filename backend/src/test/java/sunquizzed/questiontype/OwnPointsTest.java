package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Points for each answer, or by number right (ADR 0036). */
class OwnPointsTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final String MAP = """
			"view":{"west":-25,"south":34,"east":45,"north":71},"layers":["borders"]""";

	/** Three asks of one part each, by the first letters of their kinds. */
	private static final Map<String, String> DESIGNS = Map.of(
			"typed", """
					{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"},
					  {"id":"n","block":"field","number":true},
					  {"id":"l","block":"field","list":["Oslo","Bergen","Moss"]}]}]],
					 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}},
					   {"id":"k2","do":"type","blocks":["n"],"right":{"value":7,"full":0,"none":10}},
					   {"id":"k3","do":"type","blocks":["l"],"right":{"items":["Bergen"]}}]}""",
			"marked", """
					{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text","text":"Left"},
					  {"id":"b2","block":"text","text":"Right"},{"id":"m","block":"map",%s},
					  {"id":"o","block":"map",%s,"marks":[{"area":"SE"}]}]}]],
					 "asks":[{"id":"k1","do":"click","blocks":["b1","b2"],"pick":"one","right":["b1"]},
					   {"id":"k2","do":"pin","blocks":["m"],"right":{"lat":60,"lon":10,"name":"Oslo","full":1,"none":1000}},
					   {"id":"k3","do":"name","blocks":["o"]}]}""".formatted(MAP, MAP),
			"moved", """
					{"rows":[[{"id":"a1","blocks":[{"id":"t1","block":"text","text":"Eagle"},
					  {"id":"t2","block":"text","text":"Whale"},{"id":"t3","block":"text","text":"Moon"},
					  {"id":"s","block":"scale","min":1900,"max":2000}]}],
					  [{"id":"a2","blocks":[{"id":"h1","block":"text","text":"Birds"}]},
					   {"id":"a3","blocks":[{"id":"h2","block":"text","text":"Mammals"}]}]],
					 "asks":[{"id":"k1","do":"drag","blocks":["t1","t2"],"to":["a2","a3"],
					     "right":{"t1":"a2","t2":"a3"}},
					   {"id":"k2","do":"place","blocks":["t3"],"on":"s","rule":"near",
					     "right":{"values":{"t3":1969},"full":0,"none":20}}]}""");

	/** The three parts of each design, right and wrong, as parts of an answer. */
	private static final Map<String, List<List<String>>> PARTS = Map.of(
			"typed", List.of(
					List.of("k1", "\"oslo\"", "\"Rome\""),
					List.of("k2", "7", "100"),
					List.of("k3", "\"Bergen\"", "\"Moss\"")),
			"marked", List.of(
					List.of("k1", "[\"b1\"]", "[\"b2\"]"),
					List.of("k2", "{\"lat\":60,\"lon\":10}", "{\"lat\":40,\"lon\":10}"),
					List.of("k3", "{\"SE\":\"SE\"}", "{\"SE\":\"NO\"}")),
			"moved", List.of(
					List.of("k1.t1", "\"a2\"", "\"a3\""),
					List.of("k1.t2", "\"a3\"", "\"a2\""),
					List.of("k2.t3", "1969", "1900")));

	private final QuestionTypes types = TestQuestionTypes.create();
	private final Asks asks = types.asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static ObjectNode json(String text) {
		return (ObjectNode) JSON.readTree(text);
	}

	private static ObjectNode design(String name, String more) {
		ObjectNode design = json(DESIGNS.get(name));
		json("{" + more + "}").properties().forEach(field -> design.set(field.getKey(), field.getValue()));
		return design;
	}

	/** @param points of the asks in their order, null for one without */
	private static ObjectNode withPoints(ObjectNode design, Integer... points) {
		for (int i = 0; i < points.length; i++) {
			if (points[i] != null) {
				((ObjectNode) design.path("asks").path(i)).put("points", points[i]);
			}
		}
		return design;
	}

	private Judging.Judged judged(ObjectNode design, String answer, int maxPoints, Map<String, Boolean> rulings) {
		assertThat(asks.check(design, errors)).as(errors.toString()).isNotNull();
		JsonNode kept = asks.checkDraft(design, json(answer), errors);
		assertThat(errors).isEmpty();
		// What is not listed is wrong, unless ruled on.
		var ruled = new HashMap<>(Judging.unlisted(asks, design, kept));
		ruled.putAll(rulings);
		return Judging.judge(types, design, kept, ruled, Timing.LIMIT, maxPoints, Duration.ZERO,
				Duration.ofSeconds(20));
	}

	/** An answer with the first {@code right} parts right and the next {@code wrong} ones wrong. */
	private static String answer(String name, int right, int wrong) {
		ObjectNode answer = JSON.createObjectNode();
		for (int i = 0; i < right + wrong; i++) {
			List<String> part = PARTS.get(name).get(i);
			JsonNode value = JSON.readTree(part.get(i < right ? 1 : 2));
			String[] path = part.get(0).split("\\.");
			if (path.length == 1) {
				answer.set(path[0], value);
			}
			else {
				if (!answer.has(path[0])) {
					answer.putObject(path[0]);
				}
				((ObjectNode) answer.get(path[0])).set(path[1], value);
			}
		}
		return answer.toString();
	}

	@ParameterizedTest
	@CsvSource({ "typed", "marked", "moved" })
	void byNumberRightItDoesNotMatterWhichPartsAreRight(String name) {
		for (String list : List.of("[1,3,5]", "[1,2,5]")) {
			JsonNode counted = JSON.readTree(list);
			ObjectNode design = design(name, "\"pointsByCount\":" + list);
			asks.checkPoints(design, 5, errors);
			for (int right = 0; right <= 3; right++) {
				// The rest wrong, and the rest left out: neither takes anything.
				for (int wrong : new int[] { 3 - right, 0 }) {
					if (right + wrong > 0) {
						var result = judged(design, answer(name, right, wrong), 5, Map.of());
						assertThat(result.right()).isEqualTo(right);
						assertThat(result.points()).as("%s of %s", right, list)
								.isEqualTo(right == 0 ? 0 : counted.path(right - 1).asInt());
					}
				}
			}
		}
		// The third part alone is one right.
		List<String> last = PARTS.get(name).get(2);
		String[] path = last.get(0).split("\\.");
		String alone = path.length == 1 ? "{\"%s\":%s}".formatted(path[0], last.get(1))
				: "{\"%s\":{\"%s\":%s}}".formatted(path[0], path[1], last.get(1));
		assertThat(judged(design(name, "\"pointsByCount\":[1,3,5]"), alone, 5, Map.of()).points()).isEqualTo(1);
	}

	@ParameterizedTest
	@CsvSource({ "typed", "marked" })
	void eachAskGivesItsOwnPointsLessTheMinus(String name) {
		// The third has none, and so the question's 100.
		ObjectNode design = withPoints(design(name, "\"minus\":{\"wrong\":10,\"missed\":5}"), 7, 2000);

		assertThat(judged(design, answer(name, 3, 0), 100, Map.of()).points()).isEqualTo(2107);
		assertThat(judged(design, answer(name, 2, 1), 100, Map.of()).points()).isEqualTo(1997);
		assertThat(judged(design, answer(name, 1, 0), 100, Map.of()).points()).isZero();
		assertThat(judged(design, answer(name, 0, 3), 100, Map.of()).points()).isZero();
		assertThat(asks.mostPoints(design, 100)).isEqualTo(2107);
		assertThat(asks.mostPoints(design(name, ""), 100)).isEqualTo(300);
		assertThat(asks.mostPoints(design(name, "\"pointsByCount\":[1,3,5]"), 100)).isEqualTo(5);
	}

	@Test
	void theThingsThatAreMovedGiveThePointsOfTheirAsk() {
		ObjectNode design = withPoints(design("moved", ""), 10, 31);

		assertThat(judged(design, answer("moved", 3, 0), 100, Map.of()).points()).isEqualTo(51);
		assertThat(judged(design, answer("moved", 1, 2), 100, Map.of()).points()).isEqualTo(10);
		assertThat(asks.mostPoints(design, 100)).isEqualTo(51);
	}

	@Test
	void sharesBetweenNothingAndAllAreSummedAndRoundedDown() {
		// Halfway to nothing, for the number and for the year.
		ObjectNode typed = withPoints(design("typed", "\"minus\":{\"wrong\":1}"), 3, 5, 0);
		assertThat(judged(typed, "{\"k1\":\"Oslo\",\"k2\":12,\"k3\":\"Bergen\"}", 100, Map.of()).points())
				.isEqualTo(5);
		assertThat(judged(typed, "{\"k2\":12,\"k3\":\"Moss\"}", 100, Map.of()).points()).isEqualTo(1);
		// By number right, half is right.
		assertThat(judged(design("typed", "\"pointsByCount\":[1,3,5]"), "{\"k1\":\"Oslo\",\"k2\":12}", 5, Map.of())
				.points()).isEqualTo(3);
		assertThat(judged(withPoints(design("moved", ""), 10, 31),
				"{\"k1\":{\"t1\":\"a2\"},\"k2\":{\"t3\":1979}}", 100, Map.of()).points()).isEqualTo(25);
	}

	@Test
	void aRulingOfTheHostChangesThePoints() {
		ObjectNode own = withPoints(design("typed", ""), 50);
		ObjectNode counted = design("typed", "\"pointsByCount\":[1,3,5]");
		String answer = "{\"k1\":\"Olso\",\"k2\":7}";

		assertThat(judged(own, answer, 100, Map.of("k1:olso", true)).points()).isEqualTo(150);
		assertThat(judged(own, answer, 100, Map.of("k1:olso", false)).points()).isEqualTo(100);
		assertThat(judged(counted, answer, 5, Map.of("k1:olso", true)).points()).isEqualTo(3);
		assertThat(judged(counted, answer, 5, Map.of("k1:olso", false)).points()).isEqualTo(1);
		// While it waits, there is no share and nothing to count.
		assertThat(asks.judge(own, List.of(new Answer(json(answer), Duration.ZERO, 0))).getFirst())
				.isEqualTo(new Verdict(null));
	}

	private void assertFaults(JsonNode design, String... pointersAndCodes) {
		var found = new ArrayList<FieldError>();
		assertThat(asks.check(design, found)).isNull();
		assertThat(found).extracting(fault -> fault.pointer() + " " + fault.code())
				.containsExactlyInAnyOrder(pointersAndCodes);
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', value = {
			"[];          /design/pointsByCount;   too_few",
			"[1,3];       /design/pointsByCount;   too_few",
			"[1,3,5,7];   /design/pointsByCount;   too_many",
			"[-1,3,5];    /design/pointsByCount/0; out_of_range",
			"[1,3,2001];  /design/pointsByCount/2; out_of_range",
			"[1,2.5,5];   /design/pointsByCount/1; invalid",
			"[1,\"3\",5]; /design/pointsByCount/1; invalid",
			"[1,null,5];  /design/pointsByCount/1; required",
			"[3,1,5];     /design/pointsByCount/1; invalid",
			"[0,0,0];     /design/pointsByCount/2; invalid" })
	void aListThatDoesNotFitIsRefused(String list, String pointer, String code) {
		assertFaults(design("typed", "\"pointsByCount\":" + list), pointer + " " + code);
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', value = {
			"-1;    out_of_range",
			"2001;  out_of_range",
			"1.5;   invalid",
			"\"5\"; invalid" })
	void pointsOfAnAskThatDoNotFitAreRefused(String points, String code) {
		ObjectNode design = design("typed", "");
		((ObjectNode) design.path("asks").path(1)).set("points", JSON.readTree(points));

		assertFaults(design, "/design/asks/1/points " + code);
	}

	@Test
	void whereTheyMayBe() {
		// Equal numbers and 0 before the last are fine, as is null for left out.
		assertThat(asks.check(design("typed", "\"pointsByCount\":[0,0,2000]"), errors)).isNotNull();
		assertThat(asks.check(design("typed", "\"pointsByCount\":[5,5,5]"), errors)).isNotNull();
		ObjectNode left = design("typed", "\"pointsByCount\":null");
		((ObjectNode) left.path("asks").path(0)).putNull("points");
		assertThat(asks.check(left, errors).toString()).doesNotContain("pointsByCount", "points");
		assertThat(asks.check(withPoints(design("typed", ""), 0, 2000), errors).at("/asks/1/points").asInt())
				.isEqualTo(2000);
		assertThat(errors).isEmpty();

		// One part.
		String one = """
				{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]}""";
		assertFaults(withPoints(json(one), 5), "/design/asks/0/points invalid");
		ObjectNode counted = json(one);
		counted.putArray("pointsByCount").add(1).add(2);
		assertFaults(counted, "/design/pointsByCount invalid");

		// Not with minus or points of an ask.
		assertFaults(withPoints(design("typed", "\"pointsByCount\":[1,3,5],\"minus\":{\"wrong\":1}"), null, 4),
				"/design/minus invalid", "/design/asks/1/points invalid");
	}

	@Test
	void neitherGoesWithClues() {
		ObjectNode clues = design("typed", "\"stepPoints\":[50]");
		((ArrayNode) clues.at("/rows/0/0/blocks")).addObject()
				.put("id", "c").put("block", "text").put("text", "Clue").put("step", 2);

		assertThat(asks.check(clues, errors)).isNotNull();
		ObjectNode own = withPoints(clues.deepCopy(), 5, 6);
		assertFaults(own, "/design/asks/0/points invalid", "/design/asks/1/points invalid");
		clues.putArray("pointsByCount").add(1).add(3).add(5);
		assertFaults(clues, "/design/pointsByCount invalid");
	}

	@Test
	void atMostTwentyPartsAreCounted() {
		ObjectNode design = json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map",%s,"marks":[]}]}]],
				 "asks":[{"id":"k1","do":"name","blocks":["m"]}]}""".formatted(MAP));
		var marks = (ArrayNode) design.at("/rows/0/0/blocks/0/marks");
		List.of("SE", "NO", "FI", "DK", "IS", "DE", "FR", "ES", "PT", "IT", "PL", "GR", "BG", "RO", "HU", "AT", "CH",
				"BE", "NL", "IE").forEach(area -> marks.addObject().put("area", area));
		ArrayNode list = design.putArray("pointsByCount");
		IntStream.rangeClosed(1, 20).forEach(list::add);
		assertThat(asks.check(design, errors)).as(errors.toString()).isNotNull();

		marks.addObject().put("area", "GB");
		assertFaults(design, "/design/pointsByCount invalid");
		list.add(21);
		assertFaults(design, "/design/pointsByCount too_many");
	}

	@Test
	void theQuestionsPointsAreTheLastOfTheList() {
		ObjectNode design = design("typed", "\"pointsByCount\":[1,3,5]");

		asks.checkPoints(design, 5, errors);
		assertThat(errors).isEmpty();
		asks.checkPoints(design, 1000, errors);
		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(tuple("/maxPoints", "invalid"));
	}

	@Test
	void aTypeHasNeither() {
		ObjectNode layout = design("typed", "\"pointsByCount\":[1,3,5]");
		layout.path("asks").forEach(ask -> ((ObjectNode) ask).remove("right"));
		((ObjectNode) layout.at("/rows/0/0/blocks/2")).remove("list");
		((ObjectNode) layout.path("asks").path(0)).put("points", 3);

		assertThat(asks.layout(layout, errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactlyInAnyOrder(tuple("/design/pointsByCount", "invalid"),
						tuple("/design/asks/0/points", "invalid"));
	}
}
