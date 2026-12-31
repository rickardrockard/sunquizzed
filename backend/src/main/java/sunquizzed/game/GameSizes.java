package sunquizzed.game;

import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.quiz.QuizCopy;

/**
 * How much memory a game may come to hold, in bytes, estimated from its quiz and the players that it
 * can have. It is what the bounds of the running games count (ADR 0020).
 */
final class GameSizes {

	/** What the objects of a quiz take, for each byte of its JSON. */
	private static final int PER_QUIZ_BYTE = 4;
	/** What one player's answer to one part of a question takes, with what it gave. */
	private static final int PER_PART = 200;

	private GameSizes() {
	}

	/** What the games of one host, and all games, may hold together. */
	record Bounds(long perHost, long inAll) {

		static final Bounds DEFAULT = new Bounds(96L << 20, 192L << 20);
	}

	/** @param players those that the game can have */
	static long of(QuizCopy quiz, QuestionTypes types, int players) {
		long json = 0;
		long parts = 0;
		for (QuizCopy.Question question : quiz.questions()) {
			if (question.design() != null) {
				json += question.design().toString().length();
				parts += types.asks().parts(question.design());
			}
			else {
				for (var block : question.values().content()) {
					json += block.toString().length();
				}
				json += question.values().input().toString().length() + question.values().scoring().toString().length()
						+ question.type().input().toString().length();
				parts++;
			}
		}
		return PER_QUIZ_BYTE * json + PER_PART * parts * players;
	}
}
