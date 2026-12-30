package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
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

/** Maps and pins in designs, judged in the app's own outlines. */
class MapDesignTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final String PLACE = "{\"lat\":42.7,\"lon\":23.32,\"name\":\"Sofia\",\"full\":50,\"none\":1000}";

	private static final String DESIGN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"t","block":"text","text":"Where?"},
			  {"id":"m","block":"map","view":{"west":-25,"south":34,"east":45,"north":71},"country":"SE",
			   "layers":["borders","regions"],"marks":[{"area":"SE-M"},{"lat":59.33,"lon":18.07,"name":"Stockholm"}]}]}]],
			 "asks":[{"id":"k1","do":"pin","blocks":["m"],"right":{"area":"BF"}}]}""";

	private final Asks asks = TestQuestionTypes.create().asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	private static String right(String right) {
		return DESIGN.replace("{\"area\":\"BF\"}", right);
	}

	@Test
	void aMapAndAPinAreStoredAsSent() {
		for (String design : List.of(DESIGN, right(PLACE), right("{\"area\":\"SE-M\"}"),
				// The least and the most of each.
				right(PLACE.replace("42.7", "-85").replace("23.32", "180").replace("50", "5000").replace("1000", "5000")),
				DESIGN.replace("\"west\":-25", "\"west\":44.95"))) {
			assertThat(asks.check(json(design), errors)).as(design).isEqualTo(json(design));
		}
		assertThat(errors).isEmpty();
	}

	/** Each a change of the design: what is replaced, by what, and the only fault. */
	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"\"view\":{\"west\":-25,\"south\":34,\"east\":45,\"north\":71},;;blocks/1/view;required",
			"\"west\":-25,;;blocks/1/view/west;required",
			"\"west\":-25;\"west\":-181;blocks/1/view/west;out_of_range",
			"\"north\":71;\"north\":86;blocks/1/view/north;out_of_range",
			"\"west\":-25;\"west\":44.96;blocks/1/view/east;invalid",
			"\"south\":34;\"south\":72;blocks/1/view/north;invalid",
			"\"north\":71;\"north\":71,\"zoom\":1;blocks/1/view/zoom;unknown",
			"\"country\":\"SE\";\"country\":\"ZZ\";blocks/1/country;unknown",
			// A country without regions, and no path to another file.
			"\"country\":\"SE\";\"country\":\"VA\";blocks/1/country;unknown",
			"\"country\":\"SE\";\"country\":\"../countries\";blocks/1/country;unknown",
			"\"country\":\"SE\",;;blocks/1/layers/1;invalid",
			"\"layers\":[\"borders\",\"regions\"],;;blocks/1/layers;required",
			"\"regions\"];\"roads\"];blocks/1/layers/1;unknown",
			"\"regions\"];\"borders\"];blocks/1/layers/1;duplicate",
			"{\"area\":\"SE-M\"};{\"area\":\"SE-ZZ\"};blocks/1/marks/0/area;unknown",
			"{\"area\":\"SE-M\"};{\"area\":\"SE-M\",\"name\":\"x\"};blocks/1/marks/0/name;unknown",
			"\"lat\":59.33;\"lat\":86;blocks/1/marks/1/lat;out_of_range",
			",\"name\":\"Stockholm\";;blocks/1/marks/1/name;required",
			"\"id\":\"m\";\"id\":\"m\",\"text\":\"x\";blocks/1/text;unknown",
			"[\"m\"];[];/blocks;too_few",
			"[\"m\"];[\"m\",\"t\"];/blocks;too_many",
			"[\"m\"];[\"t\"];/blocks/0;invalid",
			"[\"m\"];[\"x\"];/blocks/0;unknown",
			"\"right\":{;\"pick\":\"one\",\"right\":{;/pick;unknown",
			",\"right\":{\"area\":\"BF\"};;/right;required",
			"\"BF\";\"XX\";/right/area;unknown",
			"{\"area\":\"BF\"};{\"area\":\"BF\",\"lat\":1};/right/lat;unknown",
			"{\"area\":\"BF\"};{\"lat\":1,\"lon\":181,\"name\":\"n\",\"full\":1,\"none\":1};/right/lon;out_of_range",
			"{\"area\":\"BF\"};{\"lat\":1,\"lon\":1,\"name\":\"n\",\"full\":0,\"none\":1};/right/full;out_of_range",
			"{\"area\":\"BF\"};{\"lat\":1,\"lon\":1,\"name\":\"n\",\"full\":5001,\"none\":9000};/right/full;out_of_range",
			"{\"area\":\"BF\"};{\"lat\":1,\"lon\":1,\"name\":\"n\",\"full\":50,\"none\":49};/right/none;out_of_range",
			"{\"area\":\"BF\"};{\"lat\":1,\"lon\":1,\"name\":\"n\",\"full\":50,\"none\":20001};/right/none;out_of_range",
			"{\"area\":\"BF\"};{\"lat\":1,\"lon\":1,\"name\":\"n\",\"full\":50};/right/none;required" })
	void aFaultIsNamedWhereItIs(String from, String to, String pointer, String code) {
		assertThat(DESIGN).contains(from);

		assertThat(asks.check(json(DESIGN.replace(from, to == null ? "" : to)), errors)).isNull();

		String full = pointer.startsWith("/") ? "/design/asks/0" + pointer : "/design/rows/0/0/" + pointer;
		assertThat(errors).extracting(FieldError::pointer, FieldError::code).containsExactly(tuple(full, code));
	}

	@Test
	void marksAreOneToAHundred() {
		String marks = "[{\"area\":\"SE-M\"},{\"lat\":59.33,\"lon\":18.07,\"name\":\"Stockholm\"}]";
		String many = IntStream.range(0, 101).mapToObj(i -> "{\"area\":\"SE\"}").collect(Collectors.joining(",", "[", "]"));

		asks.check(json(DESIGN.replace(marks, "[]")), errors);
		asks.check(json(DESIGN.replace(marks, many)), errors);

		assertThat(errors).extracting(FieldError::code).containsExactly("too_few", "too_many");
	}

	@ParameterizedTest
	@ValueSource(strings = { "\"west\":\"-25\"", "\"west\":[]" })
	void aWrongJsonTypeIsMalformed(String west) {
		assertThatThrownBy(() -> asks.check(json(DESIGN.replace("\"west\":-25", west)), errors))
				.isInstanceOf(ApiException.class);
	}

	@Test
	void aMapInAnAskIsHiddenWhileReadAndNothingTellsTheAnswerUntilClosed() {
		String layers = "[\"borders\",\"names\",\"townNames\",\"regionNames\",\"capitals\"]";
		String design = DESIGN.replace("[\"borders\",\"regions\"]", layers);

		assertThat(asks.shown(json(design), true, false, 1).at("/rows/0/0/blocks/1"))
				.isEqualTo(json("{\"id\":\"m\",\"block\":\"map\",\"hidden\":true}"));
		assertThat(asks.hidesAll(json(design))).isFalse();
		for (var told : List.of(List.of("{\"area\":\"BF\"}", "names"), List.of("{\"area\":\"SE-M\"}", "regionNames"),
				List.of(PLACE, "townNames"))) {
			JsonNode open = asks.shown(json(design.replace("{\"area\":\"BF\"}", told.get(0))), false, false, 1);
			assertThat(open.at("/rows/0/0/blocks/1/layers").valueStream().map(JsonNode::asString))
					.hasSize(4)
					.doesNotContain(told.get(1));
			assertThat(open.toString()).doesNotContain("\"right\"", "Stockholm", "Sofia");
		}
		JsonNode closed = asks.shown(json(design), false, true, 1);
		assertThat(closed.toString()).contains(layers, "Stockholm").doesNotContain("\"right\"");

		// Marks alone have their names kept too, whatever is asked.
		String clicked = design.replace("\"do\":\"pin\",\"blocks\":[\"m\"],\"right\":{\"area\":\"BF\"}",
				"\"do\":\"click\",\"blocks\":[\"t\",\"m\"],\"pick\":\"one\",\"right\":[\"t\"]");
		assertThat(asks.shown(json(clicked), false, false, 1).toString()).contains("SE-M").doesNotContain("Stockholm");
	}

	@Test
	void aPinIsJudgedAndItsAnswersAreNotCounted() {
		JsonNode answer = asks.checkAnswer(json(DESIGN), json("{\"k1\":{\"lat\":12.37,\"lon\":-1.52}}"), errors);

		assertThat(errors).isEmpty();
		assertThat(asks.judge(json(DESIGN), List.of(new Answer(answer, Duration.ZERO, 0, null))))
				.containsExactly(new Verdict(1.0));
		assertThat(asks.solution(json(DESIGN))).isEqualTo(json("{\"k1\":{\"area\":\"BF\"}}"));
		assertThat(asks.counts(json(DESIGN), List.of(answer))).isEmpty();
	}

	@Test
	void aLayoutKeepsTheMapButNoMarksAndNothingRight() {
		String layout = DESIGN.replace(",\"marks\":[{\"area\":\"SE-M\"},{\"lat\":59.33,\"lon\":18.07,\"name\":\"Stockholm\"}]", "")
				.replace(",\"right\":{\"area\":\"BF\"}", "");

		var stored = asks.layout(json(layout), errors);

		assertThat(errors).isEmpty();
		assertThat(json(stored.design()).at("/rows/0/0/blocks/1")).isEqualTo(json("""
				{"id":"b2","block":"map","view":{"west":-25.0,"south":34.0,"east":45.0,"north":71.0},"country":"SE",
				 "layers":["borders","regions"]}"""));
		// The order of the layers and how a number is written make no other layout; another view does.
		assertThat(asks.layout(json(layout.replace("\"borders\",\"regions\"", "\"regions\",\"borders\"")
				.replace("-25", "-25.0")), errors).key()).isEqualTo(stored.key());
		assertThat(asks.layout(json(layout.replace("-25", "-24")), errors).key()).isNotEqualTo(stored.key());

		assertThat(asks.layout(json(DESIGN), errors)).isNull();
		assertThat(errors).containsExactly(FieldError.invalid("/design/rows/0/0/blocks/1/marks"),
				FieldError.invalid("/design/asks/0/right"));
	}
}
