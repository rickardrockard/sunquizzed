package sunquizzed.quiz;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonValue;

import sunquizzed.questiontype.QuestionType;
import sunquizzed.questiontype.QuestionValues;
import sunquizzed.questiontype.Timing;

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
	 * Includes the correct answers, in {@code values.scoring()}: never send this to a player as it is.
	 *
	 * @param timing of the question as it is played: its own, or the quiz's
	 */
	public record Question(QuestionType type, Timing timing, int timeLimitSeconds, int readingTimeSeconds, int maxPoints,
			QuestionValues values) {
	}
}
