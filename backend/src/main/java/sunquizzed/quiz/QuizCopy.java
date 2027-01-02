package sunquizzed.quiz;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

import com.fasterxml.jackson.annotation.JsonValue;

import sunquizzed.questiontype.Asks;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/**
 * A quiz as it was at one version, with everything that is needed to play it. See {@link QuizCopies}.
 *
 * @param questions without the info pages, so that every number of a question counts questions only
 * @param pages the info pages, in order
 */
public record QuizCopy(UUID quizId, int version, String title, Playback playback, List<Question> questions,
		List<Page> pages) {

	/** A copy that is stored without pages, as one from before there were any, has none. */
	public QuizCopy {
		pages = pages == null ? List.of() : pages;
	}

	/** A copy without pages. */
	public QuizCopy(UUID quizId, int version, String title, Playback playback, List<Question> questions) {
		this(quizId, version, title, playback, questions, List.of());
	}

	/** The files that the questions and the pages show: what is to be held while the copy is used. */
	public Set<String> files(Asks asks) {
		var files = new LinkedHashSet<String>();
		Stream.concat(questions.stream().map(Question::design), pages.stream().map(Page::design))
				.forEach(design -> files.addAll(asks.files(design).values()));
		return files;
	}

	/**
	 * An info page.
	 *
	 * @param after how many questions come before it
	 * @param design as stored, with each set expanded: not as players may see it
	 */
	public record Page(int after, JsonNode design) {
	}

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
	 * Includes the correct answers, in the design: never send this to a player as it is.
	 *
	 * @param timing of the question as it is played: its own, or the quiz's
	 */
	public record Question(Timing timing, int timeLimitSeconds, int readingTimeSeconds, int maxPoints,
			JsonNode design) {
	}
}
