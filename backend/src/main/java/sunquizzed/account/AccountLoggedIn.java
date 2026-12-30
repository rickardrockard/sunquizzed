package sunquizzed.account;

import java.util.UUID;

/**
 * Someone has logged in. Published inside the transaction of the login, while it holds the lock that
 * makes logins run one at a time: what a listener does is committed with the account, and a
 * listener that fails fails the login.
 *
 * @param earliest whether no account is older than this one
 */
public record AccountLoggedIn(UUID accountId, boolean earliest) {
}
