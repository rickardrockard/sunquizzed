package sunquizzed.quiz;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonValue;

import sunquizzed.questiontype.QuestionType;
import sunquizzed.questiontype.QuestionValues;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/** A quiz as it was at one version, with everything that is needed to play it. See {@link QuizCopies}. */
public record QuizCopy(UUID quizId, int version, String title, Playback playback, List<Question> questions) {

	/** Whose devices play the sound and video of a quiz. */
	public enum Playback {
		HOST, PLAYERS;

		/** As in the API and the database. */
		@JsonValue
		public String code() {
			return name().toLowerCase(Locale.ROOT);
		}
	}

	/**
	 * Has a {@code type} and {@code values}, or a {@code design}. Includes the correct answers, in
	 * {@code values.scoring()} or in the design: never send this to a player as it is.
	 *
	 * @param timing of the question as it is played: its own, or the quiz's
	 */
	public record Question(QuestionType type, Timing timing, int timeLimitSeconds, int readingTimeSeconds, int maxPoints,
			QuestionValues values, JsonNode design) {

		public Question {
			// A saved game reads a missing design back as JSON's null.
			if (design != null && design.isNull()) {
				design = null;
			}
		}

		/** A question of a type. */
		public Question(QuestionType type, Timing timing, int timeLimitSeconds, int readingTimeSeconds, int maxPoints,
				QuestionValues values) {
			this(type, timing, timeLimitSeconds, readingTimeSeconds, maxPoints, values, null);
		}
	}
}
