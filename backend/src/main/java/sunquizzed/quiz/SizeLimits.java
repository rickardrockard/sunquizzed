package sunquizzed.quiz;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/**
 * The largest question and quiz that are stored and played, measured as the database stores the
 * questions: the bytes of their values, or of their design, as text. See "Sizes" in
 * {@code docs/contracts/authoring.md}. One that is stored and larger can still be read and deleted,
 * and made smaller.
 */
final class SizeLimits {

	static final int MAX_QUESTION_BYTES = 128 * 1024;
	static final int MAX_QUIZ_BYTES = 2 * 1024 * 1024;

	private SizeLimits() {
	}

	/** The sizes of one quiz's questions: the largest of them, and all together. */
	record Sizes(long largest, long total) {
	}

	/** Refuses a quiz that is too large to be played. */
	static void checkPlayable(Sizes sizes) {
		if (sizes.largest() > MAX_QUESTION_BYTES || sizes.total() > MAX_QUIZ_BYTES) {
			throw new ApiException(ErrorCode.QUIZ_TOO_LARGE);
		}
	}

	/**
	 * Refuses a change that stores a question or a quiz that is too large. A quiz that is too large
	 * already may still be changed to be no larger.
	 *
	 * @param question the size of the stored question
	 * @param before the size of the quiz before the change
	 * @param after and after it
	 */
	static void checkStored(long question, long before, long after) {
		if (question > MAX_QUESTION_BYTES) {
			throw new ApiException(ErrorCode.QUESTION_TOO_LARGE);
		}
		if (after > MAX_QUIZ_BYTES && after > before) {
			throw new ApiException(ErrorCode.QUIZ_TOO_LARGE);
		}
	}
}
