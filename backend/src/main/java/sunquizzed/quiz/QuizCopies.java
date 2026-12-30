package sunquizzed.quiz;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.questiontype.QuestionType;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.QuestionValues;
import sunquizzed.questiontype.Timing;

/** The module's public service for playing a quiz. */
@Service
public class QuizCopies {

	private final QuizRepository repository;
	private final QuestionTypes types;

	QuizCopies(QuizRepository repository, QuestionTypes types) {
		this.repository = repository;
		this.types = types;
	}

	/**
	 * Copies a quiz. It is read from one snapshot of the database, so that a change made meanwhile
	 * is either wholly in the copy or not at all.
	 *
	 * @param owner the account that asks, or null for a guest, who has the quizzes without one
	 * @throws ApiException {@code quiz_not_found}, also for a quiz of anyone else, or {@code quiz_not_playable} if it has no
	 * questions or one with an unknown block
	 */
	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public QuizCopy playableCopy(UUID quizId, UUID owner) {
		Quiz quiz = repository.find(quizId, owner).orElseThrow(() -> new ApiException(ErrorCode.QUIZ_NOT_FOUND));
		if (quiz.questions().isEmpty()) {
			throw new ApiException(ErrorCode.QUIZ_NOT_PLAYABLE);
		}
		var known = new HashMap<UUID, QuestionType>();
		var questions = new ArrayList<QuizCopy.Question>();
		for (Question question : quiz.questions()) {
			Timing timing = question.timing() == null ? quiz.timing() : question.timing();
			if (question.design() != null) {
				// Checked again, as a newer version may have stored what this one does not know.
				if (types.asks().check(question.design(), new ArrayList<>()) == null) {
					throw new ApiException(ErrorCode.QUIZ_NOT_PLAYABLE);
				}
				// With several parts, or with clues, speed gives nothing (ADR 0029).
				if (timing == Timing.SPEED && (types.asks().parts(question.design()) > 1
						|| types.asks().steps(question.design()) > 1)) {
					timing = Timing.LIMIT;
				}
				questions.add(new QuizCopy.Question(null, timing, question.timeLimitSeconds(),
						question.readingTimeSeconds(), question.maxPoints(), null, question.design()));
				continue;
			}
			QuestionType type = known.computeIfAbsent(question.typeId(), id -> types.findUsable(id).orElse(null));
			if (type == null) {
				throw new ApiException(ErrorCode.QUIZ_NOT_PLAYABLE);
			}
			questions.add(new QuizCopy.Question(type, timing, question.timeLimitSeconds(),
					question.readingTimeSeconds(), question.maxPoints(),
					new QuestionValues(question.content(), question.input(), question.scoring())));
		}
		return new QuizCopy(quiz.id(), quiz.version(), quiz.title(), quiz.playback(), questions);
	}
}
