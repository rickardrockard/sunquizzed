package sunquizzed.quiz;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Component;

import sunquizzed.media.MediaUsers;

/** Tells which quizzes the questions that use a file are in. */
@Component
class QuizUsage implements MediaUsers {

	private final QuizRepository repository;

	QuizUsage(QuizRepository repository) {
		this.repository = repository;
	}

	@Override
	public Map<UUID, Quiz> quizzesOf(Collection<UUID> questionIds) {
		return repository.quizzesOf(questionIds);
	}
}
