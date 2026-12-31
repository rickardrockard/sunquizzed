package sunquizzed.quiz;

import java.util.List;
import java.util.UUID;

import sunquizzed.error.FieldError;
import sunquizzed.error.Ids;
import sunquizzed.error.ValidationFailedException;

/** Which quiz is meant: an own one by {@code quizId}, or else a ready-made one. */
public record Which(UUID quizId, String readyId, String language, boolean smallIslands) {

	/**
	 * From a query or a body. The language and {@code smallIslands} count for a ready-made quiz only;
	 * the language is checked when the quiz is read.
	 */
	public static Which of(String quizId, String readyId, String language, Boolean smallIslands) {
		if (quizId == null && readyId == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/quizId")));
		}
		if (quizId != null && readyId != null) {
			throw new ValidationFailedException(List.of(FieldError.invalid("/readyId")));
		}
		return quizId != null ? new Which(Ids.parse(quizId), null, null, false)
				: new Which(null, readyId, language, !Boolean.FALSE.equals(smallIslands));
	}
}
