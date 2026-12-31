package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.core.io.ClassPathResource;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Naming the marks of a map, and sets of marks stored as a rule. */
class NameDesignTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final String MAP = """
			"view":{"west":-25,"south":34,"east":45,"north":71},"layers":["borders","names","townNames"]""";

	private static final String MARKS = """
			{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map",%s,
			  "marks":[{"area":"BF"},{"area":"ML"},{"lat":59.33,"lon":18.07,"name":"Town","place":"p1159151573"}]}]}]],
			 "asks":[{"id":"k1","do":"name","blocks":["m"]}]}""".formatted(MAP);

	private final Asks asks = TestQuestionTypes.create().asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	private static String set(String set) {
		return """
				{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map",%s,"set":%s}]}]],
				 "asks":[{"id":"k1","do":"name","blocks":["m"]}]}""".formatted(MAP, set);
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"{\"what\":\"countries\",\"of\":\"europe\"};46",
			"{\"what\":\"countries\",\"of\":\"europe\",\"islands\":true};47",
			"{\"what\":\"countries\",\"of\":\"africa\",\"except\":[\"EG\"]};48",
			"{\"what\":\"countries\",\"of\":\"world\",\"islands\":true};197",
			"{\"what\":\"capitals\",\"of\":\"europe\"};46",
			"{\"what\":\"regions\",\"of\":\"SE\"};21",
			"{\"what\":\"regions\",\"of\":\"SE\",\"except\":[\"SE-M\"]};20" })
	void aSetIsStoredAsARuleAndPlayedAsItsMarks(String set, int count) {
		var design = json(set(set));

		assertThat(asks.check(design, errors)).isEqualTo(design);
		var expanded = asks.expanded(design);

		assertThat(errors).isEmpty();
		assertThat(asks.parts(design)).isEqualTo(count);
		var map = expanded.at("/rows/0/0/blocks/0");
		assertThat(map.has("set")).isFalse();
		assertThat(map.path("marks")).hasSize(count);
		assertThat(asks.parts(expanded)).isEqualTo(count);
	}

	@Test
	void aSetComesBeforeTheOtherMarksAndHoldsNoneTwice() {
		var design = json(set("{\"what\":\"regions\",\"of\":\"SE\"},\"marks\":[{\"area\":\"SE-M\"},{\"area\":\"BF\"}]"));

		assertThat(asks.check(design, errors)).isNotNull();
		var marks = asks.expanded(design).at("/rows/0/0/blocks/0/marks");

		assertThat(marks).hasSize(22);
		assertThat(marks.get(21).path("area").asString()).isEqualTo("BF");
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"{\"of\":\"europe\"};/what;required",
			"{\"what\":\"rivers\",\"of\":\"europe\"};/what;unknown",
			"{\"what\":\"countries\"};/of;required",
			"{\"what\":\"countries\",\"of\":\"SE\"};/of;unknown",
			"{\"what\":\"regions\",\"of\":\"europe\"};/of;unknown",
			"{\"what\":\"countries\",\"of\":\"europe\",\"more\":1};/more;unknown",
			"{\"what\":\"countries\",\"of\":\"europe\",\"except\":[\"SE\",\"SE\"]};/except/1;duplicate",
			"{\"what\":\"countries\",\"of\":\"europe\",\"except\":[\"ZZ\"]};/except/0;unknown",
			"{\"what\":\"regions\",\"of\":\"SE\",\"except\":[\"NO-03\"]};/except/0;unknown" })
	void aFaultOfASetIsNamed(String set, String field, String code) {
		assertThat(asks.check(json(set(set)), errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(tuple("/design/rows/0/0/blocks/0/set" + field, code));
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			// A place that names no id cannot be answered, nor can two marks that share one.
			",\"place\":\"p1159151573\";;/design/asks/0/blocks/0;invalid",
			"\"ML\";\"BF\";/design/asks/0/blocks/0;invalid",
			"p1159151573;p0;/design/rows/0/0/blocks/0/marks/2/place;unknown",
			"\"do\":\"name\",;\"do\":\"name\",\"right\":[],;/design/asks/0/right;unknown" })
	void aFaultOfAMarkOrAnAskIsNamed(String from, String to, String pointer, String code) {
		assertThat(asks.check(json(MARKS.replace(from, to == null ? "" : to)), errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).containsExactly(tuple(pointer, code));
	}

	/** Marks with faults are not expanded beside a set. */
	@Test
	void tooManyFaultyMarksBesideASetAreAFault() {
		String marks = java.util.stream.Stream.generate(() -> "{\"area\":{}}").limit(101)
				.collect(java.util.stream.Collectors.joining(","));

		assertThat(asks.check(json(set("{\"what\":\"regions\",\"of\":\"SE\"},\"marks\":[" + marks + "]")),
				errors)).isNull();
		assertThat(errors).extracting(FieldError::code).containsExactly("too_many");
	}

	@Test
	void eachMarkIsAPartThatIsRightWrongOrMissed() {
		var design = json(MARKS);
		var answer = asks.checkAnswer(design, json("{\"k1\":{\"BF\":\"BF\",\"ML\":\"NE\"}}"), errors);

		assertThat(errors).isEmpty();
		var verdict = asks.judge(design, List.of(new Answer(answer, Duration.ZERO, 1))).getFirst();
		assertThat(verdict.tally()).isEqualTo(new Tally(1, 1, 1, 1));
		assertThat(asks.solution(design)).isEqualTo(json("{\"k1\":[\"BF\",\"ML\",\"p1159151573\"]}"));
		assertThat(asks.counts(design, List.of(answer, json("{\"k1\":{\"ML\":\"ML\"}}"))))
				.hasToString("{k1={BF=1, ML=1, p1159151573=0}}");
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"{};/answer;required",
			"{\"k1\":[]};/answer/k1;invalid",
			"{\"k1\":{}};/answer;required",
			"{\"k1\":{\"SE\":\"SE\"}};/answer/k1/SE;unknown",
			"{\"k1\":{\"BF\":\"ZZ\"}};/answer/k1/BF;unknown",
			"{\"k1\":{\"BF\":7}};/answer/k1/BF;unknown",
			// A place is marked, so any place may be chosen, but not the list itself.
			"{\"k1\":{\"BF\":\"places\"}};/answer/k1/BF;unknown",
			// No region is marked, so none can be chosen.
			"{\"k1\":{\"BF\":\"SE-M\"}};/answer/k1/BF;unknown" })
	void aFaultOfAnAnswerIsNamed(String answer, String pointer, String code) {
		assertThat(asks.checkAnswer(json(MARKS), json(answer), errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).containsExactly(tuple(pointer, code));
	}

	@Test
	void theNamesOfWhatIsMarkedAreHiddenUntilTheQuestionIsClosed() {
		var open = asks.shown(json(MARKS), false, false, 1).at("/rows/0/0/blocks/0");

		assertThat(open.path("layers").toString()).isEqualTo("[\"borders\"]");
		assertThat(open.path("marks").toString()).doesNotContain("Town");
		assertThat(asks.shown(json(MARKS), false, true, 1).toString()).contains("\"names\"", "townNames", "Town");
	}

	@Test
	void aPlaceOfTheMapIsAnItemOfTheListOfPlaces() {
		var design = json("""
				{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field","list":"places"}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"items":["p1159151573"]}}]}""");

		assertThat(asks.check(design, errors)).isNotNull();
		assertThat(errors).isEmpty();
	}

	/** The migration that adds the built-in type holds the layout and key that the app would make. */
	@Test
	void theBuiltInTypeIsStoredAsTheAppWould() throws IOException {
		var layout = asks.layout(json("""
				{"rows":[[{"id":"a","blocks":[{"id":"t","block":"text"}]}],[{"id":"b","blocks":[{"id":"m","block":"map",
				 "view":{"west":-180,"south":-60,"east":180,"north":80},"layers":["borders"]}]}]],
				 "asks":[{"id":"k","do":"name","blocks":["m"]}]}"""), errors);

		assertThat(errors).isEmpty();
		try (var in = new ClassPathResource("db/migration/V21__add_name_on_the_map_type.sql").getInputStream()) {
			assertThat(new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8))
					.contains("'" + layout.design() + "'", "'" + layout.key() + "'");
		}
	}

	@Test
	void whileOpenAPlaceIsNotNamedByItsIdAndIsAnsweredByTheNameItHas() {
		var design = json(MARKS);

		var shown = asks.shown(design, false, false, 1);
		var marks = shown.at("/rows/0/0/blocks/0/marks");
		assertThat(marks.get(2).path("place").asString()).isEqualTo("m2");
		assertThat(marks.get(2).path("lat").asDouble()).isEqualTo(59.33);
		assertThat(shown.toString()).doesNotContain("p1159151573", "Town");
		// Closed, all is told.
		assertThat(asks.shown(design, false, true, 1).at("/rows/0/0/blocks/0/marks/2/place").asString())
				.isEqualTo("p1159151573");

		var kept = asks.checkAnswer(design, json("{\"k1\":{\"m2\":\"p1159151573\",\"BF\":\"ML\"}}"), errors);
		assertThat(errors).isEmpty();
		assertThat(kept).isEqualTo(json("{\"k1\":{\"BF\":\"ML\",\"p1159151573\":\"p1159151573\"}}"));
		assertThat(asks.shownAnswer(design, kept))
				.isEqualTo(json("{\"k1\":{\"BF\":\"ML\",\"m2\":\"p1159151573\"}}"));
		assertThat(asks.shares(design, kept, java.util.Map.of()).at("/k1/p1159151573").asDouble()).isEqualTo(1);
	}

	@Test
	void aRefusedPlaceIsCalledWhatItWasSentAs() {
		asks.checkAnswer(json(MARKS), json("{\"k1\":{\"m2\":\"nowhere\"}}"), errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(tuple("/answer/k1/m2", "unknown"));
	}

	@Test
	void aPlaceIsAnsweredOnce() {
		asks.checkAnswer(json(MARKS), json("{\"k1\":{\"m2\":\"p1159151573\",\"p1159151573\":\"p1159151573\"}}"),
				errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(tuple("/answer/k1/m2", "duplicate"));
	}
}
