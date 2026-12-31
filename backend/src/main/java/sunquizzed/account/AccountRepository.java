package sunquizzed.account;

import java.time.OffsetDateTime;
import java.time.Instant;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class AccountRepository {

	private final JdbcClient jdbc;
	private final Clock clock;

	AccountRepository(JdbcClient jdbc, Clock clock) {
		this.jdbc = jdbc;
		this.clock = clock;
	}

	/** False also if there is no such account. */
	boolean isAdministrator(UUID id) {
		return jdbc.sql("SELECT EXISTS (SELECT FROM account WHERE id = ? AND administrator)")
				.param(id)
				.query(Boolean.class)
				.single();
	}

	/** False if this user of Keycloak has no account. */
	boolean setAdministrator(String subject, boolean administrator) {
		return jdbc.sql("UPDATE account SET administrator = ? WHERE subject = ?")
				.params(administrator, subject)
				.update() > 0;
	}

	/** Until the transaction ends, nothing else logs in as this user of Keycloak or deletes it. */
	void lockUser(String subject) {
		jdbc.sql("SELECT pg_advisory_xact_lock(1, hashtext(?))").param(subject).query().listOfRows();
	}

	/** Until the transaction ends, no other login gets here. */
	void lockLogins() {
		jdbc.sql("SELECT pg_advisory_xact_lock(hashtext('sunquizzed-login'))").query().listOfRows();
	}

	/**
	 * The id of the account of this Keycloak user, which is created if there is none. Call it with
	 * the logins locked. An existing account is not written, which would wait for what is being
	 * written for it.
	 */
	UUID findOrCreate(String subject) {
		return jdbc.sql("SELECT id FROM account WHERE subject = ?")
				.param(subject)
				.query(UUID.class)
				.optional()
				.orElseGet(() -> create(subject));
	}

	/** Never older than an account that there is already, also if the clock has been set back. */
	private UUID create(String subject) {
		return jdbc.sql("""
				INSERT INTO account (id, subject, created_at)
				VALUES (?, ?, GREATEST(?, (SELECT max(created_at) + interval '1 microsecond' FROM account)))
				RETURNING id""")
				.params(UUID.randomUUID(), subject, clock.instant().atOffset(ZoneOffset.UTC))
				.query(UUID.class)
				.single();
	}

	Optional<UUID> idOf(String subject) {
		return jdbc.sql("SELECT id FROM account WHERE subject = ?").param(subject).query(UUID.class).optional();
	}

	/**
	 * @param email null if there is none
	 * @param invitesLeft how many more invites the user can make
	 */
	record Account(UUID id, String email, int invitesLeft, boolean administrator) {
	}

	/** An account and what it has left of its invites, at the time that is the parameter. */
	private static final String ACCOUNT = """
			SELECT subject, id, email, administrator, greatest(invites - (SELECT count(*) FROM invite
					WHERE account_id = account.id AND expires_at > ?), 0) AS invites_left
			FROM account""";

	/** By user of Keycloak: every account. */
	Map<String, Account> accounts() {
		var accounts = new HashMap<String, Account>();
		jdbc.sql(ACCOUNT)
				.param(clock.instant().atOffset(ZoneOffset.UTC))
				.query((RowCallbackHandler) row -> accounts.put(row.getString("subject"), account(row)));
		return accounts;
	}

	Optional<Account> accountOf(String subject) {
		return jdbc.sql(ACCOUNT + " WHERE subject = ?")
				.params(clock.instant().atOffset(ZoneOffset.UTC), subject)
				.query((row, number) -> account(row))
				.optional();
	}

	private static Account account(ResultSet row) throws SQLException {
		return new Account(row.getObject("id", UUID.class), row.getString("email"), row.getInt("invites_left"),
				row.getBoolean("administrator"));
	}

	/** By account: the user of Keycloak, of those of these accounts that there are. */
	Map<UUID, String> subjects(Collection<UUID> ids) {
		var subjects = new HashMap<UUID, String>();
		if (!ids.isEmpty()) {
			jdbc.sql("SELECT id, subject FROM account WHERE id IN (:ids)")
					.param("ids", ids)
					.query((RowCallbackHandler) row -> subjects.put(row.getObject("id", UUID.class),
							row.getString("subject")));
		}
		return subjects;
	}

	/** The account that was created first, of those there are. */
	UUID earliest() {
		return jdbc.sql("SELECT id FROM account ORDER BY created_at, id LIMIT 1").query(UUID.class).single();
	}

	/**
	 * Keeps the account from being deleted until the transaction ends. False if there is none. Only
	 * a deletion stands in the way, which may itself be waiting for what is being written for the
	 * account. Waiting for it would hold a connection of the database, so this fails at once
	 * instead.
	 */
	boolean hold(UUID id) {
		return !jdbc.sql("SELECT id FROM account WHERE id = ? FOR KEY SHARE NOWAIT")
				.param(id)
				.query(UUID.class)
				.list()
				.isEmpty();
	}

	/** Waits for those that hold the account, and keeps others from it. False if there is none. */
	boolean lockForDeletion(UUID id) {
		return !jdbc.sql("SELECT id FROM account WHERE id = ? FOR UPDATE")
				.param(id)
				.query(UUID.class)
				.list()
				.isEmpty();
	}

	void delete(UUID id) {
		jdbc.sql("DELETE FROM account WHERE id = ?").param(id).update();
	}

	/** Notes that the administrator has set the user's password. */
	void noteReset(String subject, Instant at) {
		jdbc.sql("""
				INSERT INTO password_reset (subject, reset_at) VALUES (?, ?)
				ON CONFLICT (subject) DO UPDATE SET reset_at = excluded.reset_at""")
				.param(subject)
				.param(at.atOffset(ZoneOffset.UTC))
				.update();
	}

	Optional<Instant> resetAt(String subject) {
		return jdbc.sql("SELECT reset_at FROM password_reset WHERE subject = ?")
				.param(subject)
				.query((row, number) -> row.getObject("reset_at", OffsetDateTime.class).toInstant())
				.optional();
	}

	/** Unless the password has been set again since. */
	void forgetReset(String subject, Instant at) {
		jdbc.sql("DELETE FROM password_reset WHERE subject = ? AND reset_at = ?")
				.param(subject)
				.param(at.atOffset(ZoneOffset.UTC))
				.update();
	}

	/** Notes that the user of this account is to be deleted in Keycloak. */
	void mark(String subject) {
		jdbc.sql("DELETE FROM password_reset WHERE subject = ?").param(subject).update();
		jdbc.sql("INSERT INTO keycloak_deletion (subject) VALUES (?) ON CONFLICT DO NOTHING").param(subject).update();
	}

	void unmark(String subject) {
		jdbc.sql("DELETE FROM keycloak_deletion WHERE subject = ?").param(subject).update();
	}

	boolean isMarked(String subject) {
		return jdbc.sql("SELECT EXISTS (SELECT FROM keycloak_deletion WHERE subject = ?)")
				.param(subject)
				.query(Boolean.class)
				.single();
	}

	List<String> marked() {
		return jdbc.sql("SELECT subject FROM keycloak_deletion").query(String.class).list();
	}

	/** Null if none is remembered, or there is no such account. */
	String nickname(UUID id) {
		return jdbc.sql("SELECT nickname FROM account WHERE id = ?")
				.param(id)
				.query((row, number) -> row.getString("nickname"))
				.list()
				.stream()
				.filter(nickname -> nickname != null)
				.findFirst()
				.orElse(null);
	}

	void setEmail(UUID id, String email) {
		jdbc.sql("UPDATE account SET email = ? WHERE id = ?").params(email, id).update();
	}

	void setNickname(UUID id, String nickname) {
		jdbc.sql("UPDATE account SET nickname = ? WHERE id = ?").params(nickname, id).update();
	}
}
