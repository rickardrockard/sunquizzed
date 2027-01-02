package sunquizzed.share;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.questiontype.Judging;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/** What the player of a run sees: the state of a player in a live game, without what a host brings. */
@JsonInclude(JsonInclude.Include.NON_NULL)
record RunState(String role, Run.Phase state, String quizTitle, int questionNumber, int questionCount,
		Question question, JsonNode solution, Me me, Boolean playing, JsonNode answer, JsonNode draft,
		Boolean fromDraft, Judging.Judged result, Page page, Boolean nextPage) {

	/** An info page, with its number among those that stand together. */
	record Page(int number, int count, String playback, JsonNode design) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Question(Timing timing, Long timeLimitMillis, Long timeLeftMillis, Long readingTimeMillis,
			Long readingTimeLeftMillis, int maxPoints, Integer step, Integer stepCount, String playback,
			JsonNode design) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Me(String nickname, int points, Integer rank) {
	}
}
