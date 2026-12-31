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

/** Designs with clues: what is refused, and what is shown. */
class CluesTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final String DESIGN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"q","block":"text","text":"Where?"},
			  {"id":"c","block":"text","text":"Here.","step":2},
			  {"id":"m","block":"map","view":{"west":-180,"south":-60,"east":180,"north":80},
			   "layers":["borders","water"],"layerSteps":{"borders":3}}]}]],
			 "stepPoints":[500,100],
			 "asks":[{"id":"k1","do":"pin","blocks":["m"],"right":{"area":"NZ"}}]}""";

	private final Asks asks = TestQuestionTypes.create().asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	@Test
	void aLayerStillToComeIsOnlyInLayerSteps() {
		assertThat(asks.check(json(DESIGN), errors)).isNotNull();
		assertThat(asks.steps(json(DESIGN))).isEqualTo(3);

		JsonNode second = asks.shown(json(DESIGN), false, false, 2);

		assertThat(second.at("/rows/0/0/blocks/2/layers")).isEqualTo(json("[\"water\"]"));
		assertThat(second.at("/rows/0/0/blocks/2/layerSteps")).isEqualTo(json("{\"borders\":3}"));
		assertThat(asks.shown(json(DESIGN), false, false, 3).at("/rows/0/0/blocks/2/layers"))
				.isEqualTo(json("[\"borders\",\"water\"]"));
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"\"step\":2;\"step\":1;/design/rows/0/0/blocks/1/step;out_of_range",
			"\"step\":2;\"step\":9;/design/rows/0/0/blocks/1/step;out_of_range",
			"\"step\":2;\"step\":2.5;/design/rows/0/0/blocks/1/step;invalid",
			",\"step\":2;``;/design/rows/0/0/blocks/2/layerSteps/borders;invalid",
			"{\"borders\":3};{\"towns\":3};/design/rows/0/0/blocks/2/layerSteps;unknown",
			"\"block\":\"map\",;\"block\":\"map\",\"step\":2,;/design/rows/0/0/blocks/2/step;unknown",
			"\"blocks\":[\"m\"];\"blocks\":[\"c\"];/design/rows/0/0/blocks/1/step;invalid",
			"\"stepPoints\":[500,100],;``;/design/stepPoints;required",
			"[500,100];[500];/design/stepPoints;too_few",
			"[500,100];[500,100,0];/design/stepPoints;too_many",
			"[500,100];[100,500];/design/stepPoints/1;invalid",
			"[500,100];[2001,100];/design/stepPoints/0;out_of_range" })
	void aFaultIsNamedWhereItIs(String from, String to, String pointer, String code) {
		assertThat(DESIGN).contains(from);

		asks.check(json(DESIGN.replace(from, to)), errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).contains(tuple(pointer, code));
	}

	@Test
	void aNewClueMayReplaceTheOneBefore() {
		String replacing = DESIGN.replace("\"stepPoints\"", "\"replaceClues\":true,\"stepPoints\"");

		assertThat(asks.check(json(replacing), errors)).isNotNull();
		assertThat(errors).isEmpty();
		// The app's to draw: all that has come is still sent, and what has not is not.
		JsonNode second = asks.shown(json(replacing), false, false, 2);
		assertThat(second.path("replaceClues").asBoolean()).isTrue();
		assertThat(second.at("/rows/0/0/blocks/0/text").asString()).isEqualTo("Where?");
		assertThat(second.at("/rows/0/0/blocks/1/text").asString()).isEqualTo("Here.");
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = { "\"text\":\"Where?\";true;false;true",
			"\"text\":\"Where?\";false;false;false", "\"text\":\"Where?\";true;true;false",
			"\"step\":2;true;false;false" })
	void whatStaysIsSaidAtTheBlock(String after, String value, boolean type, boolean taken) {
		String design = DESIGN.replace(after, after + ",\"stays\":" + value);

		if (type) {
			asks.layout(json(design.replace("\"stepPoints\":[500,100],", "")
					.replace(",\"right\":{\"area\":\"NZ\"}", "")), errors);
		}
		else {
			asks.check(json(design), errors);
		}

		assertThat(errors).extracting(FieldError::pointer)
				.isEqualTo(taken ? List.of() : List.of("/design/rows/0/0/blocks/" + (after.contains("step") ? 1 : 0) + "/stays"));
	}

	@Test
	void replacingIsYesOrNoAndNotOfAType() {
		asks.check(json(DESIGN.replace("\"stepPoints\"", "\"replaceClues\":\"yes\",\"stepPoints\"")), errors);
		assertThat(errors).extracting(FieldError::pointer).containsExactly("/design/replaceClues");

		errors.clear();
		asks.layout(json(DESIGN.replace("\"stepPoints\":[500,100],", "\"replaceClues\":true,")
				.replace(",\"right\":{\"area\":\"NZ\"}", "")), errors);
		assertThat(errors).extracting(FieldError::pointer).containsExactly("/design/replaceClues");
	}

	@Test
	void theSecondStepGivesNoMoreThanTheFirst() {
		asks.checkPoints(json(DESIGN), 500, errors);
		assertThat(errors).isEmpty();

		asks.checkPoints(json(DESIGN), 499, errors);
		assertThat(errors).containsExactly(FieldError.invalid("/design/stepPoints/0"));
	}

	@Test
	void aTypeKeepsTheStepsAndTakesNoPoints() {
		String layout = DESIGN.replace("\"stepPoints\":[500,100],", "").replace(",\"right\":{\"area\":\"NZ\"}", "");

		var stored = asks.layout(json(layout), errors);
		assertThat(errors).isEmpty();
		assertThat(json(stored.design()).at("/rows/0/0/blocks/1/step").asInt()).isEqualTo(2);
		assertThat(json(stored.design()).at("/rows/0/0/blocks/2/layerSteps")).isEqualTo(json("{\"borders\":3}"));

		asks.layout(json(DESIGN.replace(",\"right\":{\"area\":\"NZ\"}", "")), errors);
		assertThat(errors).containsExactly(FieldError.invalid("/design/stepPoints"));
	}
}
