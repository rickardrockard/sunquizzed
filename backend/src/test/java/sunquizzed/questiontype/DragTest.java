package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Pairs and sorting. */
class DragTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final String PAIRS = """
			{"rows":[[{"id":"a2","blocks":[{"id":"l1","block":"text","text":"Norway"},
			  {"id":"l2","block":"text","text":"Latvia"}]},
			  {"id":"a3","blocks":[{"id":"r2","block":"text","text":"Oslo"},{"id":"r1","block":"text","text":"Riga"}]}]],
			 "asks":[{"id":"k1","do":"drag","blocks":["r2","r1"],"to":["l1","l2"],"right":{"r2":"l1","r1":"l2"}}]}""";

	private static final String SORT = """
			{"rows":[[{"id":"a1","blocks":[{"id":"b2","block":"text","text":"Eagle"},
			  {"id":"b1","block":"text","text":"Whale"},{"id":"b3","block":"text","text":"Owl"}]}],
			  [{"id":"a2","blocks":[{"id":"h1","block":"text","text":"Mammals"}]},
			   {"id":"a3","blocks":[{"id":"h2","block":"text","text":"Birds"}]}]],
			 "asks":[{"id":"k1","do":"drag","blocks":["b2","b1","b3"],"to":["a2","a3"],
			   "right":{"b2":"a3","b1":"a2","b3":"a3"}}]}""";

	private final Asks asks = TestQuestionTypes.create().asks();
	private final List<FieldError> errors = new ArrayList<>();

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	@Test
	void eachThingIsRightWrongOrMissedAndTheCountsAreOfThoseWhoPutItRight() {
		JsonNode design = asks.check(json(SORT), errors);
		assertThat(errors).isEmpty();
		JsonNode answer = asks.checkAnswer(design, json("{\"k1\":{\"b2\":\"a3\",\"b1\":\"a3\"}}"), errors);
		assertThat(errors).isEmpty();

		assertThat(asks.judge(design, List.of(new Answer(answer, Duration.ZERO, 0, null))))
				.containsExactly(new Verdict(1 / 3.0, new Tally(1, 1, 1, 1)));
		assertThat(asks.counts(design, List.of(answer)))
				.isEqualTo(Map.of("k1", Map.of("b2", 1, "b1", 0, "b3", 0)));
		assertThat(asks.solution(design).path("k1")).isEqualTo(json("{\"b2\":\"a3\",\"b1\":\"a2\",\"b3\":\"a3\"}"));
	}

	@Test
	void whatIsKeptAndRefusedIsByIdAndNotInTheOrderOfTheAsk() {
		assertThat(asks.checkAnswer(json(PAIRS), json("{\"k1\":{\"r2\":\"l1\",\"r1\":\"l2\"}}"), errors).toString())
				.isEqualTo("{\"k1\":{\"r1\":\"l2\",\"r2\":\"l1\"}}");

		asks.checkAnswer(json(PAIRS), json("{\"k1\":{\"r2\":\"x\",\"r1\":\"x\"}}"), errors);

		assertThat(errors).extracting(FieldError::pointer).containsExactly("/answer/k1/r1", "/answer/k1/r2");
	}

	@Test
	void theOrderTellsNothingUntilTheQuestionIsClosed() {
		assertThat(asks.check(json(PAIRS), errors)).isNotNull();

		JsonNode open = asks.shown(json(PAIRS), false, false, 1);

		assertThat(open.at("/rows/0/1/blocks").valueStream().map(block -> block.path("id").asString()))
				.containsExactly("r1", "r2");
		assertThat(open.at("/asks/0/blocks")).isEqualTo(json("[\"r1\",\"r2\"]"));
		assertThat(open.toString()).doesNotContain("right");
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"{\"k1\":{\"r1\":\"x\"}};/answer/k1/r1;unknown",
			"{\"k1\":{\"r1\":\"l1\",\"r2\":\"l1\"}};/answer/k1/r2;duplicate",
			"{\"k1\":{\"l1\":\"l1\"}};/answer/k1/l1;unknown" })
	void anAnswerThatDoesNotFitIsRefused(String answer, String pointer, String code) {
		assertThat(asks.checkAnswer(json(PAIRS), json(answer), errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).contains(tuple(pointer, code));
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', quoteCharacter = '`', value = {
			"[\"r2\",\"r1\"];[\"r2\"];/design/asks/0/blocks;too_few",
			"[\"l1\",\"l2\"];[\"l1\"];/design/asks/0/to;too_few",
			"[\"l1\",\"l2\"];[\"l1\",\"a2\"];/design/asks/0/to/1;invalid",
			"[\"l1\",\"l2\"];[\"l1\",\"r1\"];/design/asks/0/to/1;invalid",
			"[\"l1\",\"l2\"];[\"l1\",\"x\"];/design/asks/0/to/1;unknown",
			"[\"l1\",\"l2\"];[\"l1\",\"l1\"];/design/asks/0/to/1;duplicate",
			"\"r1\":\"l2\"};\"r1\":\"l1\"};/design/asks/0/right/r1;duplicate",
			",\"r1\":\"l2\"};};/design/asks/0/right/r1;required",
			"\"r1\":\"l2\"};\"r1\":\"a2\"};/design/asks/0/right/r1;unknown",
			"\"text\":\"Norway\";\"text\":\"Norway\",\"step\":2;/design/rows/0/0/blocks/0/step;invalid" })
	void aFaultIsNamedWhereItIs(String from, String to, String pointer, String code) {
		assertThat(PAIRS).contains(from);

		asks.check(json(PAIRS.replace(from, to)), errors);

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).contains(tuple(pointer, code));
	}

	@Test
	void aTypeKeepsWhatIsDraggedWhere() {
		String layout = SORT.replace(",\n   \"right\":{\"b2\":\"a3\",\"b1\":\"a2\",\"b3\":\"a3\"}", "");

		var stored = asks.layout(json(layout), errors);

		assertThat(errors).isEmpty();
		assertThat(json(stored.design()).at("/asks/0/to")).isEqualTo(json("[\"a2\",\"a3\"]"));
	}
}
