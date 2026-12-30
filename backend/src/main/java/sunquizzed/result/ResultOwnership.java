package sunquizzed.result;

import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import sunquizzed.account.AccountDeleted;

/** What happens to saved results when an account goes, in its transaction. */
@Component
class ResultOwnership {

	private final ResultRepository repository;

	ResultOwnership(ResultRepository repository) {
		this.repository = repository;
	}

	@EventListener
	@Transactional(propagation = Propagation.MANDATORY)
	void deleted(AccountDeleted deletion) {
		repository.lockExclusive();
		repository.deleteAccount(deletion.accountId());
	}
}
