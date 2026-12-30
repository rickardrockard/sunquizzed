package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import sunquizzed.error.ApiException;
import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.cfg.CoercionAction;
import tools.jackson.databind.cfg.CoercionInputShape;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.type.LogicalType;

/** The checks of answers, the verdicts and the points, without a database. */
class JudgingTest {

	private static final JsonMapper JSON = mapper();

	private final QuestionTypes types = new QuestionTypes(null, JSON, List.of(new TextBlock()),
			List.of(new ChoiceBlock()),
			List.of(new ChoiceMatchBlock(), new ClosestWins(), new HostJudged()), List.of());

	private static final Duration LIMIT = Duration.ofSeconds(20);

	private static final JsonNode MULTIPLE = input(true);
	private static final JsonNode SINGLE = input(false);
	private static final JsonNode TWO_CORRECT = json("""
			{"block":"choice-match","correct":["a","c"]}""");

	@ParameterizedTest
	@CsvSource({ "a c, 1", "c a, 1", "a, 0", "c, 0", "b, 0", "a b, 0", "a b c, 0", "b d, 0" })
	void onlyExactlyTheCorrectOptionsScore(String selected, double share) {
		assertThat(types.judge(MULTIPLE, TWO_CORRECT, List.of(answer(checked(MULTIPLE, selected)))))
				.containsExactly(new Verdict(share));
	}

	@Test
	void thereIsOneVerdictPerAnswerInTheSameOrder() {
		var scoring = json("{\"block\":\"choice-match\",\"correct\":[\"b\"]}");
		var answers = List.of(answer(checked(SINGLE, "b")), answer(checked(SINGLE, "a")),
				answer(checked(SINGLE, "b")));

		List<Verdict> verdicts = types.judge(SINGLE, scoring, answers);

		assertThat(verdicts).extracting(Verdict::share).containsExactly(1.0, 0.0, 1.0);
		assertThat(types.judge(SINGLE, scoring, answers)).isEqualTo(verdicts);
		assertThat(types.judge(SINGLE, scoring, List.of())).isEmpty();
	}

	@Test
	void equalAnswersAreEqualInTheOrderOfTheQuestion() {
		assertThat(check(MULTIPLE, "{\"selected\":[\"c\",\"a\"],\"x\":1}"))
				.isEqualTo(check(MULTIPLE, "{\"selected\":[\"a\",\"c\"]}"))
				.isEqualTo(json("{\"selected\":[\"a\",\"c\"]}"));
		assertThat(checked(MULTIPLE, "d c b a")).isEqualTo(json("{\"selected\":[\"a\",\"b\",\"c\",\"d\"]}"));
	}

	@Test
	void anAnswerThatDoesNotFitTheQuestionIsRefused() {
		assertThat(faults(MULTIPLE, null)).containsExactly("/answer required {}");
		assertThat(faults(MULTIPLE, "null")).containsExactly("/answer required {}");
		assertThat(faults(MULTIPLE, "{}")).containsExactly("/answer/selected required {}");
		assertThat(faults(MULTIPLE, "{\"selected\":null}")).containsExactly("/answer/selected required {}");
		assertThat(faults(MULTIPLE, "{\"selected\":[]}")).containsExactly("/answer/selected too_few {min=1}");
		assertThat(faults(SINGLE, "{\"selected\":[\"a\",\"b\"]}"))
				.containsExactly("/answer/selected too_many {max=1}");
		assertThat(faults(MULTIPLE, "{\"selected\":[\"a\",\"b\",\"c\",\"d\",\"a\"]}"))
				.containsExactly("/answer/selected too_many {max=4}");
		assertThat(faults(MULTIPLE, "{\"selected\":[\"z\",\"a\",\"a\",null]}"))
				.containsExactly("/answer/selected/0 unknown {}", "/answer/selected/2 duplicate {}",
						"/answer/selected/3 required {}");
		assertThat(faults(MULTIPLE, "{\"selected\":[\" \"]}"))
				.containsExactly("/answer/selected/0 required {}");
		assertThat(faults(MULTIPLE, "{\"selected\":[\"A\"]}"))
				.containsExactly("/answer/selected/0 unknown {}");
	}

	@ParameterizedTest
	@ValueSource(strings = { "5", "[]", "\"a\"", "{\"selected\":\"a\"}", "{\"selected\":[5]}",
			"{\"selected\":[true]}", "{\"selected\":[{}]}" })
	void anAnswerOfTheWrongJsonTypeIsMalformed(String answer) {
		assertThatThrownBy(() -> check(MULTIPLE, answer)).isInstanceOf(ApiException.class)
				.hasMessage("malformed_request");
	}

	@ParameterizedTest
	@ValueSource(strings = { "{\"block\":\"pin\"}", "{\"block\":\"choice\",\"multiple\":true}",
			"{\"block\":\"choice\",\"options\":[]}" })
	void aBrokenQuestionIsNotTheFaultOfThePlayer(String input) {
		assertThatThrownBy(() -> check(json(input), "{\"selected\":[\"a\"]}"))
				.isInstanceOf(IllegalStateException.class);
	}

	@ParameterizedTest
	@ValueSource(strings = { "{\"block\":\"guess\"}", "{\"block\":\"choice-match\"}",
			"{\"block\":\"choice-match\",\"correct\":[]}" })
	void aBrokenScoringIsRefused(String scoring) {
		assertThatThrownBy(() -> types.judge(MULTIPLE, json(scoring), List.of()))
				.isInstanceOf(IllegalStateException.class);
	}

	@ParameterizedTest
	@CsvSource({
			// The first instant, half way, the last instant of the limit and the extra second.
			"0, 1000", "1, 1000", "10000, 750", "19999, 500", "20000, 500", "20001, 500", "21000, 500",
			// A clock that steps backwards gives no more than the maximum.
			"-1000, 1000" })
	void aCorrectAnswerGivesHalfToAllOfTheMaximumBySpeed(long millis, int points) {
		assertThat(types.points(1000, 1, Timing.SPEED, Duration.ofMillis(millis), LIMIT, 0)).isEqualTo(points);
	}

	@Test
	void pointsAreRoundedToTheNearest() {
		// 1000 * (1 - 0.5 * 30 / 20000) = 999.25, and with 10 ms instead 999.75.
		assertThat(types.points(1000, 1, Timing.SPEED, Duration.ofMillis(30), LIMIT, 0)).isEqualTo(999);
		assertThat(types.points(1000, 1, Timing.SPEED, Duration.ofMillis(10), LIMIT, 0)).isEqualTo(1000);
		// Halves go up for a right answer: one to a question of 1 point is worth it however late it comes.
		assertThat(types.points(1, 1, Timing.SPEED, LIMIT, LIMIT, 0)).isEqualTo(1);
		assertThat(types.points(1, 1, Timing.SPEED, Duration.ofHours(1), LIMIT, 0)).isEqualTo(1);
		// Down for a partly right one.
		assertThat(types.points(1, 0.5, Timing.SPEED, Duration.ZERO, LIMIT, 0)).isZero();
		assertThat(types.points(1000, 0.5, Timing.SPEED, Duration.ofSeconds(10), LIMIT, 0)).isEqualTo(375);
	}

	@Test
	void aPartlyRightAnswerIsRoundedDown() {
		// So a question of 1 point is only given for a fully right answer.
		assertThat(types.points(1, 0.999, Timing.NONE, Duration.ZERO, LIMIT, 0)).isZero();
		assertThat(types.points(1000, 0.9996, Timing.NONE, Duration.ZERO, LIMIT, 0)).isEqualTo(999);
		// 0.57 * 100 is a little less than 57 as a double.
		assertThat(types.points(100, 0.57, Timing.LIMIT, Duration.ZERO, LIMIT, 0)).isEqualTo(57);
	}

	@Test
	void aWrongAnswerOrAMaximumOfZeroGivesNothing() {
		assertThat(types.points(1000, 0, Timing.SPEED, Duration.ZERO, LIMIT, 0)).isZero();
		assertThat(types.points(0, 1, Timing.SPEED, Duration.ZERO, LIMIT, 0)).isZero();
		assertThat(types.points(0, 1, Timing.SPEED, Duration.ofSeconds(21), LIMIT, 0)).isZero();
	}

	@Test
	void withoutTheSpeedBonusTheTimeDoesNotCount() {
		for (Timing timing : List.of(Timing.LIMIT, Timing.NONE)) {
			assertThat(types.points(1000, 1, timing, Duration.ofHours(1), LIMIT, 0)).isEqualTo(1000);
			assertThat(types.points(1000, 0.5, timing, Duration.ZERO, LIMIT, 0)).isEqualTo(500);
			assertThat(types.points(1000, 0, timing, Duration.ZERO, LIMIT, 0)).isZero();
		}
	}

	@Test
	void speedDoesNotDependOnTheStep() {
		assertThat(Speed.factor(Duration.ofSeconds(5), LIMIT, 4))
				.isEqualTo(Speed.factor(Duration.ofSeconds(5), LIMIT, 0))
				.isEqualTo(0.875);
	}

	@ParameterizedTest
	@ValueSource(doubles = { -0.1, 1.1, Double.NaN })
	void aShareIsFromZeroToOne(double share) {
		assertThatThrownBy(() -> new Verdict(share)).isInstanceOf(IllegalArgumentException.class);
	}

	@Test
	void aBlockCanComparePlayers() {
		var scoring = json("{\"block\":\"closest-wins\",\"target\":[\"a\",\"b\",\"c\"]}");
		var near = answer(checked(MULTIPLE, "a b"));
		var far = answer(checked(MULTIPLE, "d"));

		assertThat(types.judge(MULTIPLE, scoring, List.of(far, near, near))).extracting(Verdict::share)
				.containsExactly(0.0, 1.0, 1.0);
		// The same answer wins when nobody is closer.
		assertThat(types.judge(MULTIPLE, scoring, List.of(far))).containsExactly(new Verdict(1.0));
	}

	@Test
	void aBlockCanWaitForTheHost() {
		var scoring = json("{\"block\":\"host-judged\"}");
		JsonNode value = checked(MULTIPLE, "a");

		assertThat(types.judge(MULTIPLE, scoring, List.of(answer(value))))
				.containsExactly(new Verdict(null));
		assertThat(types.judge(MULTIPLE, scoring, List.of(new Answer(value, Duration.ZERO, 0, 0.5))))
				.containsExactly(new Verdict(0.5));
	}

	/** Test only: the answers with the fewest options wrong or missed win, whatever that number is. */
	private static final class ClosestWins extends TestScoring {

		@Override
		public String name() {
			return "closest-wins";
		}

		@Override
		public List<Verdict> judge(JsonNode input, JsonNode scoring, List<Answer> answers) {
			List<Long> distances = answers.stream()
					.map(answer -> input.path("options").valueStream()
							.map(option -> option.path("id"))
							.filter(id -> contains(scoring.path("target"), id)
									!= contains(answer.value().path("selected"), id))
							.count())
					.toList();
			long best = distances.stream().mapToLong(Long::longValue).min().orElse(0);
			return distances.stream().map(distance -> new Verdict(distance == best ? 1.0 : 0.0)).toList();
		}

		private static boolean contains(JsonNode list, JsonNode id) {
			return list.valueStream().anyMatch(id::equals);
		}
	}

	/** Test only: the host rules on every answer. */
	private static final class HostJudged extends TestScoring {

		@Override
		public String name() {
			return "host-judged";
		}

		@Override
		public List<Verdict> judge(JsonNode input, JsonNode scoring, List<Answer> answers) {
			return answers.stream().map(answer -> new Verdict(answer.hostShare())).toList();
		}
	}

	/** A test block cannot be authored. */
	private abstract static class TestScoring implements ScoringBlock {

		@Override
		public BlockValue read(JsonNode value, InputBlock.Input input, ValueReader reader) {
			throw new UnsupportedOperationException();
		}
	}

	private JsonNode check(JsonNode input, String answer) {
		return types.checkAnswer(input, json(answer), new ArrayList<>());
	}

	/** A valid answer with the options of the ids, which are separated by spaces. */
	private JsonNode checked(JsonNode input, String ids) {
		var errors = new ArrayList<FieldError>();
		var selected = JSON.valueToTree(Arrays.asList(ids.split(" ")));
		JsonNode value = types.checkAnswer(input, JSON.createObjectNode().set("selected", selected), errors);
		assertThat(errors).isEmpty();
		return value;
	}

	private List<String> faults(JsonNode input, String answer) {
		var errors = new ArrayList<FieldError>();
		assertThat(types.checkAnswer(input, json(answer), errors)).isNull();
		return errors.stream().map(e -> e.pointer() + " " + e.code() + " " + e.params()).toList();
	}

	private static Answer answer(JsonNode value) {
		return new Answer(value, Duration.ZERO, 0, null);
	}

	private static JsonNode input(boolean multiple) {
		return json("""
				{"block":"choice","multiple":%s,"options":[{"id":"a","text":"A"},{"id":"b","text":"B"},
				{"id":"c","text":"C"},{"id":"d","text":"D"}]}""".formatted(multiple));
	}

	private static JsonNode json(String text) {
		return text == null ? null : JSON.readTree(text);
	}

	/** As strict about JSON types as the application's. */
	private static JsonMapper mapper() {
		return JsonMapper.builder()
				.disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
				.withCoercionConfig(LogicalType.Textual, text -> text
						.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
						.setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail))
				.build();
	}
}
