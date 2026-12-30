package sunquizzed.quiz;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Service;

/** The module's public service: the quizzes that accounts have, for the administrator. */
@Service
public class OwnedQuizzes {

	public record Owned(UUID id, String title, int questions, Instant updatedAt) {
	}

	private final QuizRepository repository;

	OwnedQuizzes(QuizRepository repository) {
		this.repository = repository;
	}

	/** By account: how many quizzes it has. One without any is not there. */
	public Map<UUID, Integer> counts() {
		return repository.countsByOwner();
	}

	/** The account's quizzes, latest changed first. */
	public List<Owned> of(UUID account) {
		// Null would give the quizzes without an owner.
		return account == null ? List.of() : repository.list(account).stream()
				.map(quiz -> new Owned(quiz.id(), quiz.title(), quiz.questionCount(), quiz.updatedAt()))
				.toList();
	}
}
