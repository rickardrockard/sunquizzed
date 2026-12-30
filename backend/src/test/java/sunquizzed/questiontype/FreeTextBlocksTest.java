package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The rules of typed answers and of the texts that a quiz lists, without a database. */
class FreeTextBlocksTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final QuestionTypes types = TestQuestionTypes.create();

	private static final QuestionType FREE_TEXT = new QuestionType(UUID.randomUUID(), "Free text",
			List.of(json("{\"block\":\"text\"}")), json("{\"block\":\"free-text\"}"),
			json("{\"block\":\"text-match\"}"));

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	private static QuestionValues values(String input, String scoring) {
		return new QuestionValues(List.of(json("{\"text\":\"Q\"}")), input == null ? null : json(input),
				scoring == null ? null : json(scoring));
	}

	private List<String> faults(String input, String scoring) {
		var errors = new ArrayList<FieldError>();
		types.check(FREE_TEXT, values(input, scoring), errors);
		return errors.stream()
				.map(error -> (error.pointer() + " " + error.code() + " "
						+ (error.params() == null || error.params().isEmpty() ? "" : error.params())).strip())
				.collect(Collectors.toList());
	}

	private static String accepted(int count) {
		return IntStream.range(0, count)
				.mapToObj(i -> "\"t" + i + "\"")
				.collect(Collectors.joining(",", "{\"accepted\":[", "]}"));
	}

	@Test
	void aQuestionListsUpToTwentyTexts() {
		assertThat(faults("{}", accepted(0))).isEmpty();
		assertThat(faults("{}", accepted(20))).isEmpty();
		assertThat(faults("{}", accepted(21))).containsExactly("/scoring/accepted too_many {max=20}");
		assertThat(faults(null, null)).containsExactly("/input required", "/scoring required");
		assertThat(faults("{}", "{}")).containsExactly("/scoring/accepted required");
		assertThat(faults("{}", "{\"accepted\":[\"ok\",null,\" \",\"" + "x".repeat(101) + "\",\"\\u200B\"]}"))
				.containsExactly("/scoring/accepted/1 required", "/scoring/accepted/2 required",
						"/scoring/accepted/3 too_long {max=100}", "/scoring/accepted/4 invalid");
	}

	@Test
	void theListedTextsAreStoredAsAnswersAreAndUnknownFieldsDropped() {
		var errors = new ArrayList<FieldError>();
		QuestionValues stored = types.check(FREE_TEXT,
				values("{\"x\":1}", "{\"accepted\":[\"  A\\u030Asa \\t\\n Öberg  \"],\"x\":1}"), errors);

		assertThat(errors).isEmpty();
		assertThat(stored.input()).isEqualTo(json("{}"));
		assertThat(stored.scoring()).isEqualTo(json("{\"accepted\":[\"Åsa Öberg\"]}"));
	}

	@Test
	void equalAnswersHaveOneKey() {
		JsonNode input = FREE_TEXT.input();
		var keys = Set.of(" Åsa  Öberg ", "ÅSA ÖBERG", "a\u030Asa\u00A0öberg").stream()
				.map(text -> types.key(input, types.checkAnswer(input, JSON.valueToTree(Map.of("text", text)),
						new ArrayList<>())))
				.collect(Collectors.toSet());

		assertThat(keys).containsExactly("åsa öberg");
		assertThat(types.key(input, json("{\"text\":\"Asa oberg\"}"))).isNotEqualTo("åsa öberg");
		assertThat(types.key(input, json("{\"text\":\"Åsa, Öberg\"}"))).isNotEqualTo("åsa öberg");
	}

	@Test
	void aListedTextIsCorrectAndOthersWaitUnlessTheHostHasRuled() {
		JsonNode scoring = json("{\"block\":\"text-match\",\"accepted\":[\"Oslo\"]}");
		var answers = Map.of("OSLO", -1.0, "Bergen", -1.0, "Moss", 1.0, "oslo", 0.0);
		answers.forEach((text, ruling) -> {
			var verdict = types.judge(FREE_TEXT.input(), scoring,
					List.of(new Answer(JSON.valueToTree(Map.of("text", text)), Duration.ZERO, 0,
							ruling < 0 ? null : ruling)));
			Double expected = ruling >= 0 ? ruling : text.equals("OSLO") ? Double.valueOf(1) : null;
			assertThat(verdict).containsExactly(new Verdict(expected));
		});
	}
}
