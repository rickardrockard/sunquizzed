package sunquizzed.quiz;

import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import sunquizzed.account.AccountDeleted;
import sunquizzed.account.AccountLoggedIn;

/** What happens to quizzes when accounts come and go (ADR 0010), in their transaction. */
@Component
class QuizOwnership {

	private final QuizRepository repository;

	QuizOwnership(QuizRepository repository) {
		this.repository = repository;
	}

	/** The quizzes made before login, or by guests since, go to the earliest account. */
	@EventListener
	@Transactional(propagation = Propagation.MANDATORY)
	void loggedIn(AccountLoggedIn login) {
		if (login.earliest()) {
			repository.takeOver(login.accountId());
		}
	}

	@EventListener
	@Transactional(propagation = Propagation.MANDATORY)
	void deleted(AccountDeleted deletion) {
		repository.deleteAllOf(deletion.accountId());
	}
}
