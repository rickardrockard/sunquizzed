package sunquizzed.account;

import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.stereotype.Service;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/**
 * The module's public service: the users, for the administrator (ADR 0024 and 0025). A user is one
 * of Keycloak, or an account; one without an account registered and has not logged in with an
 * invite. A user that is marked to be deleted is none any more.
 *
 * <p>What needs Keycloak gives {@code login_unavailable} while it does not answer. An id that is no
 * user's gives {@code user_not_found}.
 */
@Service
public class Users {

	/** The id goes into the path of a request to Keycloak, so nothing that could change the path. */
	private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{1,100}");
	/** Without those that are read as one another. */
	private static final String PASSWORD_CHARACTERS = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
	private static final int PASSWORD_LENGTH = 16;

	/**
	 * @param username null if Keycloak no longer has the user, and so for {@code registeredAt}
	 * @param accountId null for one without an account
	 * @param email null if there is none
	 * @param invitesLeft how many more invites the user can make; 0 without an account
	 * @param administrator whether the user is an administrator; false without an account
	 */
	public record User(String id, String username, Instant registeredAt, UUID accountId, String email,
			int invitesLeft, boolean administrator) {

		public boolean hasAccount() {
			return accountId != null;
		}
	}

	private final AccountRepository repository;
	private final Keycloak keycloak;
	private final AccountService accounts;
	private final DeletedAccounts deleted;
	private final ResetUsers resets;
	private final Invites invites;
	private final GoogleAfterReset afterReset;
	private final SecureRandom random = new SecureRandom();

	Users(AccountRepository repository, Keycloak keycloak, AccountService accounts, 			DeletedAccounts deleted, ResetUsers resets,
			Invites invites,
			GoogleAfterReset afterReset) {
		this.afterReset = afterReset;
		this.invites = invites;
		this.repository = repository;
		this.keycloak = keycloak;
		this.accounts = accounts;
		this.deleted = deleted;
		this.resets = resets;
	}

	/** Every user, in no particular order. */
	public List<User> list() {
		List<Keycloak.User> found = keycloak.users();
		Set<String> marked = new HashSet<>(repository.marked());
		Map<String, AccountRepository.Account> withAccount = repository.accounts();
		var users = new ArrayList<User>();
		var listed = new HashSet<String>();
		for (Keycloak.User user : found) {
			listed.add(user.id());
			AccountRepository.Account account = withAccount.get(user.id());
			// One that was deleted after Keycloak was asked is no longer marked, but is known here.
			if (account != null || !marked.contains(user.id()) && !deleted.hasSubject(user.id())) {
				users.add(user(user, account));
			}
		}
		withAccount.forEach((subject, account) -> {
			if (!listed.contains(subject)) {
				users.add(withoutKeycloak(subject, account));
			}
		});
		return users;
	}

	public User get(String id) {
		checkId(id);
		var found = keycloak.user(id);
		AccountRepository.Account account = repository.accountOf(id).orElse(null);
		if (account == null) {
			return found.filter(user -> !isGone(id)).map(user -> user(user, null)).orElseThrow(Users::unknown);
		}
		return found.map(user -> user(user, account))
				.orElseGet(() -> withoutKeycloak(id, account));
	}

	/** Whether too many wrong passwords have locked the user out; false for one that Keycloak lacks. */
	public boolean locked(User user) {
		return user.username() != null && keycloak.isLocked(user.id());
	}

	/**
	 * Sets a temporary password, which is returned and kept nowhere, ends the user's sessions,
	 * removes the link to Google, and lifts the lock.
	 */
	public String resetPassword(String id) {
		checkId(id);
		requireUser(id);
		// First: should the rest fail, one rather has too few rights than too many.
		repository.setAdministrator(id, false);
		var password = new StringBuilder();
		for (int i = 0; i < PASSWORD_LENGTH; i++) {
			password.append(PASSWORD_CHARACTERS.charAt(random.nextInt(PASSWORD_CHARACTERS.length())));
		}
		// Before the password: no login comes between.
		afterReset.passwordReset(id);
		keycloak.setTemporaryPassword(id, password.toString());
		try {
			// Keycloak first: a login that is under way there then gets no tokens.
			keycloak.logOut(id);
		}
		finally {
			resets.reset(id);
		}
		// Whoever got into the account may have linked their own (ADR 0035), also while Google is
		// off, as a link outlives that. One that is written later does not count: GoogleAfterReset.
		keycloak.removeLink(id, Google.PROVIDER);
		keycloak.unlock(id);
		return password.toString();
	}

	public void unlock(String id) {
		checkId(id);
		requireUser(id);
		keycloak.unlock(id);
	}

	/**
	 * Sets how many more invites the user can make. A user without an account can have none:
	 * {@code user_not_found}. Keycloak is not needed.
	 */
	public void setInvites(String id, int left) {
		checkId(id);
		if (!repository.idOf(id).map(account -> invites.setLeft(account, left)).orElse(false)) {
			throw unknown();
		}
	}

	/**
	 * Makes the user an administrator, or takes that away. A user without an account cannot be one:
	 * {@code user_not_found}. Keycloak is not needed.
	 */
	public void setAdministrator(String id, boolean administrator) {
		checkId(id);
		if (!repository.setAdministrator(id, administrator)) {
			throw unknown();
		}
	}

	/**
	 * Deletes the user, with the account and all that it has (ADR 0010 and 0017). One with an
	 * account can be deleted also while Keycloak does not answer (ADR 0022).
	 */
	public void delete(String id) {
		checkId(id);
		if (repository.idOf(id).isEmpty()) {
			requireUser(id);
		}
		accounts.deleteUser(id);
	}

	private boolean isGone(String subject) {
		return repository.isMarked(subject) || deleted.hasSubject(subject);
	}

	private void requireUser(String id) {
		if (isGone(id) || keycloak.user(id).isEmpty()) {
			throw unknown();
		}
	}

	private static User user(Keycloak.User user, AccountRepository.Account account) {
		return new User(user.id(), user.username(), user.created().truncatedTo(ChronoUnit.SECONDS),
				account == null ? null : account.id(), account == null ? null : account.email(),
				account == null ? 0 : account.invitesLeft(),
				account != null && account.administrator());
	}

	/** An account whose user Keycloak no longer has. */
	private static User withoutKeycloak(String id, AccountRepository.Account account) {
		return new User(id, null, null, account.id(), account.email(), account.invitesLeft(),
				account.administrator());
	}

	private static void checkId(String id) {
		if (!ID.matcher(id).matches()) {
			throw unknown();
		}
	}

	private static ApiException unknown() {
		return new ApiException(ErrorCode.USER_NOT_FOUND);
	}
}
