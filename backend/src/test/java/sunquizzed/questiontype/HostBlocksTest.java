package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import sunquizzed.error.ApiException;
import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** What a type that a host makes can hold (ADR 0018), without a database. */
class HostBlocksTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final QuestionTypes types = TestQuestionTypes.create();

	private final List<FieldError> errors = new ArrayList<>();

	private static final String TEXT = "[{\"block\":\"text\"}]";
	private static final String FREE = "{\"block\":\"free-text\"}";

	private JsonNode blocks(String content, String input) {
		String blocks = types.blocksOf(content == null ? null : JSON.readTree(content).valueStream().toList(),
				input == null ? null : JSON.readTree(input), errors);
		return blocks == null ? null : JSON.readTree(blocks);
	}

	@Test
	void theStoredBlocksHoldOnlyWhatIsKnownAndTheScoringOfTheInput() {
		assertThat(blocks("""
				[{"block":"text","x":1},{"block":"media","file":"a.jpg"},{"block":"media"},{"block":"media"}]""", """
				{"x":1,"block":"choice","multiple":true,
				 "options":[{"id":"a","text":"Yes","x":1},{"id":"b","text":"No"}]}"""))
				.isEqualTo(JSON.readTree("""
						{"content":[{"block":"text"},{"block":"media"},{"block":"media"},{"block":"media"}],
						 "input":{"block":"choice","multiple":true,
						  "options":[{"id":"a","text":"Yes"},{"id":"b","text":"No"}]},
						 "scoring":{"block":"choice-match"}}"""));
		assertThat(blocks(TEXT, "{\"block\":\"free-text\",\"multiple\":true}")).isEqualTo(JSON.readTree("""
				{"content":[{"block":"text"}],"input":{"block":"free-text"},"scoring":{"block":"text-match"}}"""));
		assertThat(blocks(TEXT, "{\"block\":\"choice\",\"multiple\":false,\"options\":null}").path("input")
				.has("options")).isFalse();
		assertThat(errors).isEmpty();
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', value = {
			"[];/content;too_few",
			"[{\"block\":\"text\"},{\"block\":\"media\"},{\"block\":\"media\"},{\"block\":\"media\"},{\"block\":\"media\"}];/content;too_many",
			"[null];/content/0;required",
			"[{}];/content/0/block;required",
			"[{\"block\":\"sound\"}];/content/0/block;unknown",
			"[{\"block\":\"media\"}];/content/0/block;invalid",
			"[{\"block\":\"text\"},{\"block\":\"text\"}];/content/1/block;invalid" })
	void oneTextThenAtMostThreeFiles(String content, String pointer, String code) {
		assertThat(blocks(content, FREE)).isNull();
		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(org.assertj.core.groups.Tuple.tuple(pointer, code));
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', value = {
			"{};/input/block;required",
			"{\"block\":\"pairs\"};/input/block;unknown",
			"{\"block\":\"choice\"};/input/multiple;required",
			"{\"block\":\"choice\",\"multiple\":true,\"options\":[]};/input/options;too_few",
			"{\"block\":\"choice\",\"multiple\":true,\"options\":[{\"id\":\"a\",\"text\":\"A\"},{\"id\":\"c\",\"text\":\"C\"}]};/input/options/1/id;invalid",
			"{\"block\":\"choice\",\"multiple\":true,\"options\":[{\"id\":\"a\",\"text\":\"A\"},{\"id\":\"a\",\"text\":\"B\"}]};/input/options/1/id;duplicate",
			"{\"block\":\"choice\",\"multiple\":true,\"options\":[{\"id\":\"a\",\"text\":\"A\"},{\"id\":\"b\",\"text\":\" \"}]};/input/options/1/text;required",
			"{\"block\":\"choice\",\"multiple\":true,\"options\":[{\"id\":\"a\",\"text\":\"A\"},null]};/input/options/1;required" })
	void anInputHasItsSettings(String input, String pointer, String code) {
		assertThat(blocks(TEXT, input)).isNull();
		assertThat(errors).extracting(FieldError::pointer, FieldError::code)
				.containsExactly(org.assertj.core.groups.Tuple.tuple(pointer, code));
	}

	@Test
	void tooManyFixedOptionsAreRefused() {
		var options = new StringBuilder();
		for (char id = 'a'; id <= 'g'; id++) {
			options.append(options.isEmpty() ? "" : ",").append("{\"id\":\"%s\",\"text\":\"T\"}".formatted(id));
		}

		assertThat(blocks(TEXT, "{\"block\":\"choice\",\"multiple\":true,\"options\":[%s]}".formatted(options)))
				.isNull();
		assertThat(errors).containsExactly(FieldError.tooMany("/input/options", 6));
	}

	@Test
	void missingPartsAreAllReported() {
		assertThat(blocks(null, null)).isNull();
		assertThat(errors).containsExactly(FieldError.required("/content"), FieldError.required("/input"));
	}

	@ParameterizedTest
	@ValueSource(strings = { "[\"text\"]", "[{\"block\":[]}]" })
	void aWrongJsonTypeIsMalformed(String content) {
		assertThatThrownBy(() -> blocks(content, FREE)).isInstanceOf(ApiException.class);
		assertThatThrownBy(() -> blocks(TEXT, "{\"block\":\"choice\",\"multiple\":\"yes\"}"))
				.isInstanceOf(ApiException.class);
	}
}
