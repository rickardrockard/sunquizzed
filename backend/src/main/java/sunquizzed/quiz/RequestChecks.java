package sunquizzed.quiz;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.Ids;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/** The checks of a request that need nothing stored. */
final class RequestChecks {

	static final int MAX_TITLE_LENGTH = 100;
	static final int MIN_TIME_LIMIT_SECONDS = 5;
	static final int MAX_TIME_LIMIT_SECONDS = 120;
	/** Of a question with a design, which may hold many things to do (ADR 0029). */
	static final int MAX_DESIGN_TIME_LIMIT_SECONDS = 600;
	static final int MIN_READING_TIME_SECONDS = 0;
	static final int MAX_READING_TIME_SECONDS = 60;
	/** Long enough for parts to be played before the time starts. */
	static final int MAX_DESIGN_READING_TIME_SECONDS = 300;
	static final int MIN_MAX_POINTS = 0;
	static final int MAX_MAX_POINTS = 2000;

	private RequestChecks() {
	}

	static String title(TitleRequest request) {
		var errors = new ArrayList<FieldError>();
		TextChecks.check(request.title(), "/title", MAX_TITLE_LENGTH, errors);
		ValidationFailedException.throwIfAny(errors);
		return request.title();
	}

	/** The changes of a quiz, of which there is at least one. */
	static QuizChange change(QuizChangeRequest request) {
		Timing timing = timing(request.timing());
		QuizCopy.Playback playback = playback(request.playback());
		if (request.title() != null || timing == null && playback == null) {
			title(new TitleRequest(request.title()));
		}
		return new QuizChange(request.title(), timing, playback);
	}

	/** @param title or null to keep it, and so for the others */
	record QuizChange(String title, Timing timing, QuizCopy.Playback playback) {
	}

	/** As {@link #timing}. */
	private static QuizCopy.Playback playback(JsonNode value) {
		if (value == null || value.isNull()) {
			return null;
		}
		for (QuizCopy.Playback playback : QuizCopy.Playback.values()) {
			if (value.isString() && playback.code().equals(value.asString())) {
				return playback;
			}
		}
		throw new ApiException(ErrorCode.MALFORMED_REQUEST);
	}

	/**
	 * Returns null if left out or null.
	 *
	 * @throws ApiException {@code malformed_request} for anything but the code of a timing
	 */
	static Timing timing(JsonNode value) {
		if (value == null || value.isNull()) {
			return null;
		}
		// Only the codes: a mapper would also take ordinal numbers.
		for (Timing timing : Timing.values()) {
			if (value.isString() && timing.code().equals(value.asString())) {
				return timing;
			}
		}
		throw new ApiException(ErrorCode.MALFORMED_REQUEST);
	}

	/** See {@link Ids#read}. */
	static UUID id(JsonNode value) {
		return Ids.read(value);
	}

	private static UUID id(String text) {
		return TextChecks.isBlank(text) ? null : Ids.parse(text);
	}

	/** See {@link Ids#isId}. */
	static boolean isId(String text) {
		return Ids.isId(text);
	}

	static void timeAndPoints(QuestionRequest request, List<FieldError> errors) {
		boolean designed = request.design() != null && !request.design().isNull();
		range(request.timeLimitSeconds(), "/timeLimitSeconds", MIN_TIME_LIMIT_SECONDS,
				designed ? MAX_DESIGN_TIME_LIMIT_SECONDS : MAX_TIME_LIMIT_SECONDS,
				errors);
		range(request.readingTimeSeconds(), "/readingTimeSeconds", MIN_READING_TIME_SECONDS,
				designed ? MAX_DESIGN_READING_TIME_SECONDS : MAX_READING_TIME_SECONDS, errors);
		range(request.maxPoints(), "/maxPoints", MIN_MAX_POINTS, MAX_MAX_POINTS, errors);
	}

	private static void range(Integer value, String pointer, int min, int max, List<FieldError> errors) {
		if (value == null) {
			errors.add(FieldError.required(pointer));
		}
		else if (value < min || value > max) {
			errors.add(FieldError.outOfRange(pointer, min, max));
		}
	}

	static List<UUID> questionOrder(QuestionOrderRequest request) {
		if (request.questionIds() == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/questionIds")));
		}
		if (request.questionIds().size() > QuizService.MAX_QUESTIONS) {
			throw new ValidationFailedException(
					List.of(FieldError.tooMany("/questionIds", QuizService.MAX_QUESTIONS)));
		}
		var ids = new ArrayList<UUID>();
		var errors = new ArrayList<FieldError>();
		for (int i = 0; i < request.questionIds().size(); i++) {
			UUID id = id(request.questionIds().get(i));
			if (id == null) {
				errors.add(FieldError.required("/questionIds/" + i));
			}
			ids.add(id);
		}
		ValidationFailedException.throwIfAny(errors);
		return ids;
	}
}
