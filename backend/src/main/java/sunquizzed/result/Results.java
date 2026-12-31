package sunquizzed.result;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

import tools.jackson.databind.JsonNode;

/** What the history answers, see "History" in {@code docs/contracts/accounts.md}. */
final class Results {

	private Results() {
	}

	/** @param next the {@code before} of the following page, or none on the last one */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Page<T>(List<T> games, UUID next) {
	}

	/** @param correct how many of the questions got a full share */
	record Played(UUID gameId, Instant finishedAt, String quizTitle, int place, int points, int playerCount,
			int correct, int questionsPlayed, int questionCount) {
	}

	record PlayedDetail(UUID gameId, Instant finishedAt, String quizTitle, int place, int points, int playerCount,
			int correct, int questionsPlayed, int questionCount, List<PlayedQuestion> questions) {
	}

	/** Without {@code share} and {@code points}, the player was not in the question. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record PlayedQuestion(int number, int maxPoints, JsonNode design,
			JsonNode solution, JsonNode answer, Double share, Integer points, Integer right, Integer wrong,
			Integer missed, JsonNode shares) {
	}

	record Hosted(UUID gameId, Instant finishedAt, String quizTitle, int playerCount, int questionsPlayed,
			int questionCount) {
	}

	record HostedDetail(UUID gameId, Instant finishedAt, String quizTitle, int playerCount, int questionsPlayed,
			int questionCount, List<HostedPlayer> players, List<HostedQuestion> questions) {
	}

	/**
	 * A closed question of a hosted game. What is not known is left out.
	 *
	 * @param counts by ask, how many answered in each way, where answers can be counted
	 * @param players how many were in the question and have a judged answer, or none
	 * @param right how many of them had a full share, of a question with one part
	 * @param share their average share, of a question with several
	 */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record HostedQuestion(int number, JsonNode design, JsonNode solution, Map<String, Map<String, Integer>> counts,
			Integer players, Integer right, Double share) {
	}

	/** @param nickname none once it has been cleared */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record HostedPlayer(int place, String nickname, int points, Boolean you) {
	}
}
