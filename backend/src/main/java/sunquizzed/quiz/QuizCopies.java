package sunquizzed.quiz;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.questiontype.Asks;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.json.JsonMapper;

/** The module's public service for playing a quiz. */
@Service
public class QuizCopies {

	private final QuizRepository repository;
	private final QuestionTypes types;

	private final ReadyQuizzes ready;
	private final JsonMapper json;

	QuizCopies(QuizRepository repository, QuestionTypes types, ReadyQuizzes ready, JsonMapper json) {
		this.ready = ready;
		this.json = json;
		this.repository = repository;
		this.types = types;
	}

	/**
	 * A quiz that comes with the app, to be played as it is. Its id and version stand for what is
	 * played, so that the history keeps each as it was.
	 *
	 * @throws ApiException {@code quiz_not_found}
	 */
	public QuizCopy readyCopy(String readyId, String language, boolean smallIslands) {
		var quiz = ready.get(readyId, language, smallIslands);
		var questions = quiz.questions()
				.stream()
				.map(question -> new QuizCopy.Question(quiz.timing(), question.timeLimitSeconds(),
						question.readingTimeSeconds(), question.maxPoints(),
						types.asks().expanded(question.design())))
				.toList();
		UUID id = UUID.nameUUIDFromBytes(("ready:" + readyId + ":" + language).getBytes(StandardCharsets.UTF_8));
		int version = json.writeValueAsString(List.of(quiz.title(), questions)).hashCode() & Integer.MAX_VALUE;
		// The quizzes that come with the app have no info pages.
		return new QuizCopy(id, version, quiz.title(), quiz.playback(), questions);
	}

	/**
	 * Copies a quiz, with its info pages apart from its questions. It is read from one snapshot of the database, so that a change made meanwhile
	 * is either wholly in the copy or not at all.
	 *
	 * @param owner the account that asks, or null for a guest, who has the quizzes without one
	 * @throws ApiException {@code quiz_not_found}, also for a quiz of anyone else,
	 * {@code quiz_too_large}, or {@code quiz_not_playable} if it has no questions, or a question
	 * or page with an unknown block
	 */
	@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
	public QuizCopy playableCopy(UUID quizId, UUID owner) {
		if (!repository.exists(quizId, owner)) {
			throw new ApiException(ErrorCode.QUIZ_NOT_FOUND);
		}
		// Before the questions are read, so that what is too large is never taken into memory.
		SizeLimits.checkPlayable(repository.sizes(quizId));
		Quiz quiz = repository.find(quizId, owner).orElseThrow(() -> new ApiException(ErrorCode.QUIZ_NOT_FOUND));
		var questions = new ArrayList<QuizCopy.Question>();
		var pages = new ArrayList<QuizCopy.Page>();
		for (Question question : quiz.questions()) {
			// Checked again, as a newer version may have stored what this one does not know.
			if (types.asks().check(question.design(), new ArrayList<>()) == null) {
				throw new ApiException(ErrorCode.QUIZ_NOT_PLAYABLE);
			}
			if (Asks.isPage(question.design())) {
				pages.add(new QuizCopy.Page(questions.size(), types.asks().expanded(question.design())));
				continue;
			}
			Timing timing = question.timing().orElse(quiz.timing());
			// With several parts, or with clues, speed gives nothing (ADR 0029).
			if (timing == Timing.SPEED
					&& (types.asks().parts(question.design()) > 1 || types.asks().steps(question.design()) > 1)) {
				timing = Timing.LIMIT;
			}
			questions.add(new QuizCopy.Question(timing, question.timeLimitSeconds(), question.readingTimeSeconds(),
					question.maxPoints(), types.asks().expanded(question.design())));
		}
		if (questions.isEmpty()) {
			throw new ApiException(ErrorCode.QUIZ_NOT_PLAYABLE);
		}
		return new QuizCopy(quiz.id(), quiz.version(), quiz.title(), quiz.playback(), questions, pages);
	}
}
