package sunquizzed.result;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import sunquizzed.questiontype.Tally;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;

/**
 * A game as it ended, to be saved. Nothing in it changes later.
 *
 * @param quizId and {@code version} name the quiz that was played: the questions of one version are
 * stored once
 * @param host the host's account, or null for a guest
 * @param questionsClosed how many questions closed, which are the first ones
 * @param players those in the game when it ended, in the order that they joined
 */
public record FinishedGame(UUID id, UUID quizId, int version, String title, List<Question> questions, UUID host,
		Instant finishedAt, int questionsClosed, List<Player> players) {

	/**
	 * A question as it was played: each block with its values, or else its design.
	 *
	 * @param timing as played. Questions saved before there was a choice lack it, and had
	 * {@link Timing#SPEED}.
	 */
	public record Question(int maxPoints, Timing timing, int timeLimitSeconds, List<JsonNode> content,
			JsonNode input, JsonNode scoring, JsonNode design) {

		/** A question of a type. */
		public Question(int maxPoints, Timing timing, int timeLimitSeconds, List<JsonNode> content, JsonNode input,
				JsonNode scoring) {
			this(maxPoints, timing, timeLimitSeconds, content, input, scoring, null);
		}

		public Question {
			// What is read back without a design holds JSON's null.
			if (design != null && design.isNull()) {
				design = null;
			}
			if (timing == null) {
				timing = Timing.SPEED;
			}
		}
	}

	/** @param account or null for a guest */
	public record Player(UUID account, String nickname, int place, int points, List<Answered> answers) {
	}

	/**
	 * A closed question that the player was in.
	 *
	 * @param number counted from 1
	 * @param answer or null without one
	 * @param share how correct, from 0 to 1, or null while it waits for the host
	 * @param tally of a question with several parts, otherwise null
	 * @param shares of such a question too: how right each filled part is, by ask
	 * @param maxPoints what the answer could give when it was sent, or null without one and in older games
	 */
	public record Answered(int number, JsonNode answer, Double share, Integer points, Tally tally,
			JsonNode shares, Integer maxPoints) {

		/** To a question with one part. */
		public Answered(int number, JsonNode answer, Double share, Integer points) {
			this(number, answer, share, points, null, null, null);
		}

		public Answered {
			// What is read back without an answer holds JSON's null, which the history leaves out.
			if (answer != null && answer.isNull()) {
				answer = null;
			}
			if (shares != null && shares.isNull()) {
				shares = null;
			}
		}
	}
}
