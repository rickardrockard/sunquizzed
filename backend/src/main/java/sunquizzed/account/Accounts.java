package sunquizzed.account;

import java.sql.SQLException;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;

import org.springframework.dao.DataAccessException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/** The module's public service: who is logged in, and keeping their account in place. */
@Service
public class Accounts {

	/** PostgreSQL's {@code lock_not_available}. */
	private static final String LOCKED = "55P03";

	private final AccountRepository repository;

	Accounts(AccountRepository repository) {
		this.repository = repository;
	}

	/** The account of the current request, or null for a guest. */
	public UUID current() {
		Authentication login = SecurityContextHolder.getContext().getAuthentication();
		return login != null && login.getPrincipal() instanceof AccountUser user ? user.accountId() : null;
	}

	/** The nickname of the current account, or else its user name; null for a guest. */
	public String playerName() {
		Authentication login = SecurityContextHolder.getContext().getAuthentication();
		if (login == null || !(login.getPrincipal() instanceof AccountUser user)) {
			return null;
		}
		String nickname = repository.nickname(user.accountId());
		return nickname != null ? nickname : user.username();
	}

	/**
	 * Whether the current request is an administrator's by a user's own login, which the
	 * administrator's page does not log out.
	 */
	public boolean administratorByOwnLogin() {
		return Administrator.byAccount();
	}

	/** The user's id, which is Keycloak's, for each of these accounts that there is. */
	public Map<UUID, String> userIds(Collection<UUID> accountIds) {
		return repository.subjects(accountIds);
	}

	/**
	 * Keeps the account from being deleted until the transaction ends. Call it before writing
	 * anything that belongs to an account, and before locking any such row: a deletion takes the
	 * account first, so the other order can deadlock.
	 *
	 * @param accountId null for a guest, which does nothing
	 * @throws ApiException {@code login_required} if the account has been deleted, or
	 * {@code login_unavailable} while it is being deleted: it is not yet known whether it will be
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	public void hold(UUID accountId) {
		if (accountId != null && !holdIfPresent(accountId)) {
			throw new ApiException(ErrorCode.LOGIN_REQUIRED);
		}
	}

	/**
	 * As {@link #hold}, but for what is written also when the account is gone.
	 *
	 * @return false if the account has been deleted
	 * @throws ApiException {@code login_unavailable} while it is being deleted
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	public boolean holdIfPresent(UUID accountId) {
		return held(accountId);
	}

	/**
	 * Remembers the nickname that the account used in its latest game. Nothing happens if the
	 * account has been deleted.
	 *
	 * @throws ApiException {@code login_unavailable} while the account is being deleted
	 */
	@Transactional
	public void rememberNickname(UUID accountId, String nickname) {
		if (held(accountId)) {
			repository.setNickname(accountId, nickname);
		}
	}

	private boolean held(UUID accountId) {
		try {
			return repository.hold(accountId);
		}
		catch (DataAccessException failure) {
			if (failure.getMostSpecificCause() instanceof SQLException sql && LOCKED.equals(sql.getSQLState())) {
				throw new ApiException(ErrorCode.LOGIN_UNAVAILABLE);
			}
			throw failure;
		}
	}
}
