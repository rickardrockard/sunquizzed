package sunquizzed.quiz;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * The quizzes that come with the app, see "Quizzes that come with the app" in
 * {@code docs/contracts/studio.md}: the files {@code ready-quizzes/<id>.json}, where the title and
 * each {@code text} hold both languages. An id is never used for another quiz.
 */
@Component
class ReadyQuizzes {

	/** In the order that they are listed. */
	private static final List<String> IDS = List.of("africa-countries", "asia-countries", "europe-countries",
			"north-america-countries", "south-america-countries", "oceania-countries", "world-countries",
			"europe-capitals", "sweden-regions");
	private static final List<String> LANGUAGES = List.of("sv", "en");

	private final Map<String, JsonNode> files = new LinkedHashMap<>();

	ReadyQuizzes(JsonMapper json) {
		for (String id : IDS) {
			try (InputStream in = new ClassPathResource("ready-quizzes/" + id + ".json").getInputStream()) {
				files.put(id, json.readTree(in));
			}
			catch (IOException e) {
				throw new UncheckedIOException(e);
			}
		}
	}

	List<Summary> list(String language) {
		check(language);
		return IDS.stream()
				.map(id -> get(id, language))
				.map(quiz -> new Summary(quiz.id(), quiz.title(), quiz.questions().size()))
				.toList();
	}

	/**
	 * @throws ValidationFailedException for no language, or another one
	 * @throws ApiException {@code quiz_not_found}
	 */
	ReadyQuiz get(String id, String language) {
		check(language);
		JsonNode file = files.get(id);
		if (file == null) {
			throw new ApiException(ErrorCode.QUIZ_NOT_FOUND);
		}
		var questions = new ArrayList<Question>();
		for (JsonNode question : file.path("questions")) {
			JsonNode design = question.path("design").deepCopy();
			translate(design, language);
			questions.add(new Question(question.path("timeLimitSeconds").asInt(),
					question.path("readingTimeSeconds").asInt(), question.path("maxPoints").asInt(), design));
		}
		// Speed gives nothing in a question with several parts.
		return new ReadyQuiz(id, file.path("title").path(language).asString(), Timing.LIMIT,
				QuizCopy.Playback.HOST, questions);
	}

	private static void check(String language) {
		if (language == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/language")));
		}
		if (!LANGUAGES.contains(language)) {
			throw new ValidationFailedException(List.of(FieldError.unknown("/language")));
		}
	}

	private static void translate(JsonNode value, String language) {
		if (value instanceof ObjectNode object && object.path("text").isObject()) {
			object.put("text", object.path("text").path(language).asString());
		}
		value.forEach(each -> translate(each, language));
	}

	record Summary(String id, String title, int questionCount) {
	}

	record ReadyQuiz(String id, String title, Timing timing, QuizCopy.Playback playback, List<Question> questions) {
	}

	/** Its timing is the quiz's. */
	record Question(int timeLimitSeconds, int readingTimeSeconds, int maxPoints, JsonNode design) {
	}
}
