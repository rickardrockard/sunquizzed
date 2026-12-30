package sunquizzed.result;

import java.time.Instant;
import java.util.List;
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
	record PlayedQuestion(int number, int maxPoints, List<JsonNode> content, JsonNode input, JsonNode design,
			JsonNode solution, JsonNode answer, Double share, Integer points, Integer right, Integer wrong,
			Integer missed, JsonNode shares) {
	}

	record Hosted(UUID gameId, Instant finishedAt, String quizTitle, int playerCount, int questionsPlayed,
			int questionCount) {
	}

	record HostedDetail(UUID gameId, Instant finishedAt, String quizTitle, int playerCount, int questionsPlayed,
			int questionCount, List<HostedPlayer> players) {
	}

	/** @param nickname none once it has been cleared */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record HostedPlayer(int place, String nickname, int points, Boolean you) {
	}
}
