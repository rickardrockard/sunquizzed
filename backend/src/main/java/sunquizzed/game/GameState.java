package sunquizzed.game;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;

/**
 * What one participant sees of a game, sent whole after each change. A field that does not apply is
 * null and left out. See "State" in {@code docs/contracts/live-game.md}, and {@link GameViews}, which
 * decides who sees what.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
record GameState(long revision, String role, Phase state, String quizTitle, int questionNumber, int questionCount,
		int playerCount, Question question, JsonNode solution, Me me, Boolean playing, JsonNode answer, JsonNode draft,
		Boolean fromDraft, Result result, Answers answers, List<PlayerEntry> players, List<Standing> leaderboard,
		Boolean trial, Boolean locked, Page page, Boolean nextPage) {

	enum Phase {
		LOBBY, QUESTION_READING, QUESTION_OPEN, QUESTION_CLOSED, LEADERBOARD, PAGE, FINISHED
	}

	/**
	 * While the question is being read, {@code timeLeftMillis} is left out, and the reading time and
	 * what is left of it are sent. Only then. Without a time limit, neither it nor what is left of it
	 * is sent. In the design, what is not to be seen yet is left out.
	 */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Question(Timing timing, Long timeLimitMillis, Long timeLeftMillis, Long readingTimeMillis,
			Long readingTimeLeftMillis, int maxPoints, Integer step, Integer stepCount,
			QuizCopy.Playback playback,
			JsonNode design) {

		Question withDesign(JsonNode other) {
			return new Question(timing, timeLimitMillis, timeLeftMillis, readingTimeMillis,
					readingTimeLeftMillis, maxPoints, step, stepCount, playback, other);
		}
	}

	/**
	 * The info page that is shown, see {@code docs/contracts/pages.md}.
	 *
	 * @param number from 1, among the {@code count} that stand together here
	 */
	record Page(int number, int count, QuizCopy.Playback playback, JsonNode design) {
	}

	record Me(String nickname, int points, int rank) {
	}

	/** With {@code right}, {@code wrong} and {@code missed} for a question with several parts. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Result(double share, int points, Integer right, Integer wrong, Integer missed, JsonNode shares,
			int maxPoints) {

		Result(double share, int points, int maxPoints) {
			this(share, points, null, null, null, null, maxPoints);
		}
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Answers(int received, int expected, Map<String, ?> counts, Map<String, List<Given>> given,
			List<Group> groups) {
	}

	/** One player's answer to an ask of a design, and how right it was. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Given(JsonNode answer, String nickname, Double share) {
	}

	/** Equal answers that the host rules on as one. Without {@code correct}, they wait for that. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Group(String ask, String key, String text, int count, Boolean correct) {
	}

	record PlayerEntry(UUID id, String nickname, boolean connected) {
	}

	record Standing(int rank, String nickname, int points, int gained) {
	}
}
