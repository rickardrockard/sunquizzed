package sunquizzed.account;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Logging in to an account, and deleting it. Both run in one transaction with what other modules do
 * about them, see {@link AccountLoggedIn} and {@link AccountDeleted}.
 */
@Service
class AccountService {

	private static final Logger log = LoggerFactory.getLogger(AccountService.class);

	private final AccountRepository repository;
	private final UserDeletions userDeletions;
	private final DeletedAccounts deleted;
	private final ApplicationEventPublisher events;
	private final TransactionTemplate transaction;
	private final Registration registration;
	private final Invites invites;

	/** Thrown for a login of a user who has no account and may not get one (ADR 0025). */
	static class Uninvited extends RuntimeException {

		private static final long serialVersionUID = 1L;
	}

	AccountService(AccountRepository repository, UserDeletions userDeletions, DeletedAccounts deleted,
			ApplicationEventPublisher events, TransactionTemplate transaction, Registration registration,
			Invites invites) {
		this.registration = registration;
		this.invites = invites;
		this.repository = repository;
		this.userDeletions = userDeletions;
		this.deleted = deleted;
		this.events = events;
		this.transaction = transaction;
	}

	/**
	 * The id of the account of this user of Keycloak, which the first login creates if registration
	 * is open or the invite is valid. The new account uses up the invite, and gets its email
	 * address. An account that there is already never does.
	 *
	 * @param inviteToken the token of the invite that the browser has opened, or null
	 */
	UUID logIn(String subject, String inviteToken) {
		var used = new Invites.Invite[1];
		UUID account = transaction.execute(status -> {
			// Waits for a deletion of this user, which would otherwise get a new account here.
			repository.lockUser(subject);
			// The mark first: what is no longer marked is among the deleted by then.
			if (repository.isMarked(subject) || deleted.hasSubject(subject)) {
				throw new IllegalStateException("The user has been deleted");
			}
			// Logins run one at a time from here on, so that one account is the first, and one
			// invite gives one account.
			repository.lockLogins();
			if (repository.idOf(subject).isEmpty()) {
				used[0] = invites.take(inviteToken).orElse(null);
				if (used[0] == null && registration.mode() != Registration.Mode.OPEN) {
					throw new Uninvited();
				}
			}
			UUID id = repository.findOrCreate(subject);
			if (used[0] != null) {
				repository.setEmail(id, used[0].email());
			}
			events.publishEvent(new AccountLoggedIn(id, id.equals(repository.earliest())));
			return id;
		});
		if (used[0] != null) {
			log.info("An account was made with the invite {}", used[0].id());
		}
		return account;
	}

	/**
	 * Deletes the account and all that refers to it, then the user in Keycloak (ADR 0022). The first
	 * part happens wholly or not at all, and marks the user to be deleted. From then on the deletion
	 * is certain: if Keycloak cannot do its part now, it is done later.
	 */
	void delete(AccountUser user) {
		transaction.executeWithoutResult(status -> {
			repository.lockUser(user.getSubject());
			// False if another request has deleted it meanwhile.
			if (deleteAccount(user.accountId())) {
				repository.mark(user.getSubject());
			}
		});
		// Only now: after a failed commit, the session is needed to try again.
		deleted.addAccount(user.accountId());
		userDeletions.finish(user.getSubject());
	}

	/** As {@link #delete}, for a user who may have no account (ADR 0025). */
	void deleteUser(String subject) {
		UUID account = transaction.execute(status -> {
			repository.lockUser(subject);
			UUID id = repository.idOf(subject).orElse(null);
			if (id != null) {
				deleteAccount(id);
			}
			repository.mark(subject);
			return id;
		});
		if (account != null) {
			deleted.addAccount(account);
		}
		userDeletions.finish(subject);
	}

	/** Call it with the user locked. */
	private boolean deleteAccount(UUID id) {
		// Waits for everything that is being written for the account.
		if (!repository.lockForDeletion(id)) {
			return false;
		}
		events.publishEvent(new AccountDeleted(id));
		repository.delete(id);
		return true;
	}
}
