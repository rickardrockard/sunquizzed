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

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * The quizzes that come with the app, see "Quizzes that come with the app" in
 * {@code docs/contracts/studio.md}: the files {@code ready-quizzes/<id>.json}, where the title and
 * each {@code text} hold both languages. An id is never used for another quiz. A file may say its
 * {@code timing}, otherwise it is {@code limit}, and a question that it is of a
 * {@code smallIsland} country. The flag quizzes are made by {@code scripts/flags/quizzes.mjs}.
 */
@Component
class ReadyQuizzes {

	/** In the order that they are listed. */
	private static final List<String> IDS = List.of("africa-countries", "asia-countries", "europe-countries",
			"north-america-countries", "south-america-countries", "oceania-countries", "world-countries",
			"europe-capitals", "sweden-regions", "africa-flags", "asia-flags", "europe-flags", "north-america-flags",
			"south-america-flags", "oceania-flags");
	private static final List<String> LANGUAGES = List.of("sv", "en");

	private final Map<String, JsonNode> files = new LinkedHashMap<>();
	private final QuestionTypes types;

	ReadyQuizzes(JsonMapper json, QuestionTypes types) {
		this.types = types;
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
		return IDS.stream().map(id -> summary(id, language)).toList();
	}

	private Summary summary(String id, String language) {
		ReadyQuiz quiz = get(id, language, true);
		int parts = parts(quiz);
		int without = parts(get(id, language, false));
		return new Summary(id, quiz.title(), quiz.questions().size(), parts, without < parts ? without : null);
	}

	/** How many are to be named, or otherwise answered. */
	private int parts(ReadyQuiz quiz) {
		return quiz.questions().stream().mapToInt(question -> types.asks().parts(question.design())).sum();
	}

	/**
	 * @param smallIslands whether a set of countries, or of their capitals, has the small island countries,
	 * and whether their own questions are there
	 * @throws ValidationFailedException for no language, or another one
	 * @throws ApiException {@code quiz_not_found}
	 */
	ReadyQuiz get(String id, String language, boolean smallIslands) {
		check(language);
		JsonNode file = files.get(id);
		if (file == null) {
			throw new ApiException(ErrorCode.QUIZ_NOT_FOUND);
		}
		var questions = new ArrayList<Question>();
		for (JsonNode question : file.path("questions")) {
			if (!smallIslands && question.path("smallIsland").asBoolean(false)) {
				continue;
			}
			JsonNode design = question.path("design").deepCopy();
			translate(design, language);
			choose(design, smallIslands);
			questions.add(new Question(question.path("timeLimitSeconds").asInt(),
					question.path("readingTimeSeconds").asInt(), question.path("maxPoints").asInt(),
					types.asks().withFlags(design)));
		}
		// Not speed unless the file says so: it gives nothing in a question with several parts.
		Timing timing = file.path("timing").asString("limit").equals("speed") ? Timing.SPEED : Timing.LIMIT;
		return new ReadyQuiz(id, file.path("title").path(language).asString(), timing,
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

	/** Regions have no such countries among them. */
	private static void choose(JsonNode value, boolean smallIslands) {
		if (value instanceof ObjectNode object && object.path("set") instanceof ObjectNode set
				&& !set.path("what").asString().equals("regions")) {
			set.put("islands", smallIslands);
		}
		value.forEach(each -> choose(each, smallIslands));
	}

	/** @param partsWithoutSmallIslands left out if the quiz has no small island countries */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Summary(String id, String title, int questionCount, int parts, Integer partsWithoutSmallIslands) {
	}

	record ReadyQuiz(String id, String title, Timing timing, QuizCopy.Playback playback, List<Question> questions) {
	}

	/** Its timing is the quiz's. */
	record Question(int timeLimitSeconds, int readingTimeSeconds, int maxPoints, JsonNode design) {
	}
}
