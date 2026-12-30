package sunquizzed.account;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** The table of requests and invites. One that has run out is as if it were not there. */
@Repository
class InviteRepository {

	/**
	 * @param email null if the invite has none, as are the times that it has not
	 * @param from the user of Keycloak who made it, or null
	 */
	record Row(UUID id, String email, Instant requestedAt, Instant expiresAt, String from) {
	}

	/** @param account who made it, or null */
	record Deleted(UUID id, UUID account, Instant expiresAt) {
	}

	private final JdbcClient jdbc;

	InviteRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** Until the transaction ends, no other adds a row. */
	void lock() {
		jdbc.sql("SELECT pg_advisory_xact_lock(hashtext('sunquizzed-invite'))").query().listOfRows();
	}

	void deleteExpired(Instant now) {
		jdbc.sql("DELETE FROM invite WHERE expires_at <= ?").param(utc(now)).update();
	}

	/** How many rows began as requests, approved ones included. */
	int countRequested(Instant now) {
		return jdbc.sql("""
				SELECT count(*) FROM invite
				WHERE requested_at IS NOT NULL AND (expires_at IS NULL OR expires_at > ?)""")
				.param(utc(now))
				.query(Integer.class)
				.single();
	}

	/** How many wait for a link. Those never run out. */
	int countWaiting() {
		return jdbc.sql("SELECT count(*) FROM invite WHERE token_hash IS NULL").query(Integer.class).single();
	}

	/**
	 * A new request, or a new time for the one that the address has. A row that the administrator
	 * made stays as it is: it began as no request.
	 */
	void request(String email, Instant now) {
		jdbc.sql("""
				INSERT INTO invite (id, email, requested_at) VALUES (?, ?, ?)
				ON CONFLICT (lower(email)) DO UPDATE SET requested_at = excluded.requested_at
				WHERE invite.requested_at IS NOT NULL""")
				.params(UUID.randomUUID(), email, utc(now))
				.update();
	}

	/** False if the address has a row already. */
	boolean insert(UUID id, String email, byte[] tokenHash, Instant expiresAt) {
		return jdbc.sql("""
				INSERT INTO invite (id, email, token_hash, expires_at) VALUES (?, ?, ?, ?)
				ON CONFLICT (lower(email)) DO NOTHING""")
				.params(id, email, tokenHash, utc(expiresAt))
				.update() == 1;
	}

	/** One that a user makes. */
	void insertOwn(UUID id, UUID account, byte[] tokenHash, Instant expiresAt) {
		jdbc.sql("INSERT INTO invite (id, account_id, token_hash, expires_at) VALUES (?, ?, ?, ?)")
				.params(id, account, tokenHash, utc(expiresAt))
				.update();
	}

	/** Those of the user that work, soonest to run out first. */
	List<Invites.Own> listOf(UUID account, Instant now) {
		return jdbc.sql("""
				SELECT id, expires_at FROM invite WHERE account_id = ? AND expires_at > ?
				ORDER BY expires_at, id""")
				.params(account, utc(now))
				.query((row, number) -> new Invites.Own(row.getObject("id", UUID.class),
						instant(row.getObject("expires_at", OffsetDateTime.class))))
				.list();
	}

	/** False if the user has no such invite that works. */
	boolean cancel(UUID id, UUID account, Instant now) {
		return jdbc.sql("DELETE FROM invite WHERE id = ? AND account_id = ? AND expires_at > ?")
				.params(id, account, utc(now))
				.update() == 1;
	}

	/*
	 * Who changes the number of a user's invites, or counts them to add one, locks the account first,
	 * and only then the invites. A deletion of the account takes them in the same order. This lock
	 * leaves those that only hold the account alone.
	 */

	/** False if there is no such account. */
	boolean lockAccount(UUID account) {
		return !jdbc.sql("SELECT id FROM account WHERE id = ? FOR NO KEY UPDATE")
				.param(account)
				.query(UUID.class)
				.list()
				.isEmpty();
	}

	/** Locks the account of who made the invite of this token, if a user did. */
	void lockMaker(byte[] tokenHash) {
		jdbc.sql("""
				SELECT id FROM account WHERE id = (SELECT account_id FROM invite WHERE token_hash = ?)
				FOR NO KEY UPDATE""")
				.param(tokenHash)
				.query()
				.listOfRows();
	}

	/** Locks the accounts of those who made these invites, in an order that all take. */
	void lockMakers(Collection<UUID> ids) {
		if (!ids.isEmpty()) {
			jdbc.sql("""
					SELECT id FROM account WHERE id IN (SELECT account_id FROM invite WHERE id IN (:ids))
					ORDER BY id FOR NO KEY UPDATE""")
					.param("ids", ids)
					.query()
					.listOfRows();
		}
	}

	/** How many more the user can make. Empty if there is no such account. */
	Optional<Integer> left(UUID account, Instant now) {
		// Never less than none, also if the clock has been set back.
		return jdbc.sql("""
				SELECT greatest(invites - (SELECT count(*) FROM invite
						WHERE account_id = account.id AND expires_at > ?), 0)
				FROM account WHERE id = ?""")
				.params(utc(now), account)
				.query(Integer.class)
				.optional();
	}

	/** Call it with the account locked. */
	void setLeft(UUID account, int left, Instant now) {
		jdbc.sql("""
				UPDATE account SET invites = ? + (SELECT count(*) FROM invite
						WHERE account_id = account.id AND expires_at > ?)
				WHERE id = ?""")
				.params(left, utc(now), account)
				.update();
	}

	/** One of the user's invites is gone for good. */
	void useUp(UUID account) {
		jdbc.sql("UPDATE account SET invites = invites - 1 WHERE id = ?").param(account).update();
	}

	/** Replaces the link, if there is one. False if there is no such row, or a user made it. */
	boolean link(UUID id, byte[] tokenHash, Instant expiresAt, Instant now) {
		return jdbc.sql("""
				UPDATE invite SET token_hash = ?, expires_at = ?
				WHERE id = ? AND account_id IS NULL AND (expires_at IS NULL OR expires_at > ?)""")
				.params(tokenHash, utc(expiresAt), id, utc(now))
				.update() == 1;
	}

	/** Those without a link first, oldest first; then by when they run out. */
	List<Row> list(Instant now) {
		return jdbc.sql("""
				SELECT invite.id, invite.email, requested_at, expires_at, subject
				FROM invite LEFT JOIN account ON account.id = invite.account_id
				WHERE expires_at IS NULL OR expires_at > ?
				ORDER BY expires_at NULLS FIRST, requested_at, invite.id""")
				.param(utc(now))
				.query((row, number) -> new Row(row.getObject("id", UUID.class), row.getString("email"),
						instant(row.getObject("requested_at", OffsetDateTime.class)),
						instant(row.getObject("expires_at", OffsetDateTime.class)), row.getString("subject")))
				.list();
	}

	/** Those of these that there were. */
	List<Deleted> delete(Collection<UUID> ids) {
		return ids.isEmpty() ? List.of()
				: jdbc.sql("DELETE FROM invite WHERE id IN (:ids) RETURNING id, account_id, expires_at")
						.param("ids", ids)
						.query((row, number) -> new Deleted(row.getObject("id", UUID.class),
								row.getObject("account_id", UUID.class),
								instant(row.getObject("expires_at", OffsetDateTime.class))))
						.list();
	}

	Optional<Invites.Invite> find(byte[] tokenHash, Instant now) {
		return invite("SELECT id, email, account_id FROM invite WHERE token_hash = ? AND expires_at > ?", tokenHash, now);
	}

	/** Deletes it: of several at the same moment, one gets it. */
	Optional<Invites.Invite> take(byte[] tokenHash, Instant now) {
		return invite("DELETE FROM invite WHERE token_hash = ? AND expires_at > ? RETURNING id, email, account_id",
				tokenHash,
				now);
	}

	private Optional<Invites.Invite> invite(String sql, byte[] tokenHash, Instant now) {
		return jdbc.sql(sql)
				.params(tokenHash, utc(now))
				.query((row, number) -> new Invites.Invite(row.getObject("id", UUID.class), row.getString("email"),
						row.getObject("account_id", UUID.class)))
				.optional();
	}

	private static OffsetDateTime utc(Instant instant) {
		return instant.atOffset(ZoneOffset.UTC);
	}

	private static Instant instant(OffsetDateTime time) {
		return time == null ? null : time.toInstant();
	}
}
