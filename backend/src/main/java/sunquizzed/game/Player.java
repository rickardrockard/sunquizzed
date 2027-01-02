package sunquizzed.game;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import sunquizzed.questiontype.Tally;

import tools.jackson.databind.JsonNode;

class Player extends Participant {

	/**
	 * An answer as it was accepted.
	 *
	 * @param value in the form that equal answers share
	 * @param elapsed from the opening of the question to the arrival of the answer
	 * @param key what the host rules on it by, or null if the host does not rule on such answers
	 * @param step the step at which it arrived, or null for the first
	 * @param fromDraft true if it was never sent, but was filled in when the question closed;
	 * otherwise null
	 */
	record Submitted(JsonNode value, Duration elapsed, String key, Integer step, Boolean fromDraft) {

		Submitted(JsonNode value, Duration elapsed, String key, Integer step) {
			this(value, elapsed, key, step, null);
		}

		Submitted(JsonNode value, Duration elapsed, String key) {
			this(value, elapsed, key, null);
		}
	}

	/**
	 * What the closed question gave.
	 *
	 * @param tally of a question with several parts, otherwise null
	 * @param shares of such a question too: how right each filled part is, by ask
	 */
	record Result(double share, int points, Tally tally, JsonNode shares) {

		Result {
			// What is read back without them holds JSON's null.
			if (shares != null && shares.isNull()) {
				shares = null;
			}
		}

		Result(double share, int points, Tally tally) {
			this(share, points, tally, null);
		}

		Result(double share, int points) {
			this(share, points, null);
		}
	}

	/** What is filled in of an answer, but not yet sent. */
	record Draft(int question, JsonNode value) {
	}

	/** What the host knows the player by. */
	final UUID id;
	final String nickname;
	/** The first question that the player takes part in: the next one at the time of joining. */
	final int firstQuestion;
	/** By question number. Those to earlier questions are kept, so that they can be sent again. */
	final Map<Integer, Submitted> answers = new HashMap<>();
	int points;
	/** The latest, which may be to an earlier question. Not saved. */
	Draft draft;
	/** For the current question, once it has closed and if the player took part in it. */
	Result result;
	/**
	 * By question number, for each closed question that the player was in. A result is null while
	 * the answer waits for the host.
	 */
	final Map<Integer, Result> results = new HashMap<>();
	/** As last shown to the host. */
	boolean connected = true;
	boolean removed;

	Player(Game game, String token, Instant now, String nickname) {
		super(game, token, now);
		this.id = UUID.randomUUID();
		this.nickname = nickname;
		this.firstQuestion = game.questionNumber + 1;
	}

	/** A player as saved. */
	Player(Game game, UUID id, String nickname, int firstQuestion, Set<String> tokens, Instant now) {
		super(game, null, now);
		this.id = id;
		this.nickname = nickname;
		this.firstQuestion = firstQuestion;
		this.tokens.addAll(tokens);
	}

	boolean playing() {
		return game.questionNumber >= firstQuestion;
	}
}
