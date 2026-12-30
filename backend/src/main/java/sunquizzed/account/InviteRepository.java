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

	/** @param email null if the invite has none, as are the times that it has not */
	record Row(UUID id, String email, Instant requestedAt, Instant expiresAt) {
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

	/** Replaces the link, if there is one. False if there is no such row. */
	boolean link(UUID id, byte[] tokenHash, Instant expiresAt, Instant now) {
		return jdbc.sql("""
				UPDATE invite SET token_hash = ?, expires_at = ?
				WHERE id = ? AND (expires_at IS NULL OR expires_at > ?)""")
				.params(tokenHash, utc(expiresAt), id, utc(now))
				.update() == 1;
	}

	/** Those without a link first, oldest first; then by when they run out. */
	List<Row> list(Instant now) {
		return jdbc.sql("""
				SELECT id, email, requested_at, expires_at FROM invite
				WHERE expires_at IS NULL OR expires_at > ?
				ORDER BY expires_at NULLS FIRST, requested_at, id""")
				.param(utc(now))
				.query((row, number) -> new Row(row.getObject("id", UUID.class), row.getString("email"),
						instant(row.getObject("requested_at", OffsetDateTime.class)),
						instant(row.getObject("expires_at", OffsetDateTime.class))))
				.list();
	}

	/** Those of these that there were. */
	List<UUID> delete(Collection<UUID> ids) {
		return ids.isEmpty() ? List.of()
				: jdbc.sql("DELETE FROM invite WHERE id IN (:ids) RETURNING id")
						.param("ids", ids)
						.query(UUID.class)
						.list();
	}

	Optional<Invites.Invite> find(byte[] tokenHash, Instant now) {
		return invite("SELECT id, email FROM invite WHERE token_hash = ? AND expires_at > ?", tokenHash, now);
	}

	/** Deletes it: of several at the same moment, one gets it. */
	Optional<Invites.Invite> take(byte[] tokenHash, Instant now) {
		return invite("DELETE FROM invite WHERE token_hash = ? AND expires_at > ? RETURNING id, email", tokenHash,
				now);
	}

	private Optional<Invites.Invite> invite(String sql, byte[] tokenHash, Instant now) {
		return jdbc.sql(sql)
				.params(tokenHash, utc(now))
				.query((row, number) -> new Invites.Invite(row.getObject("id", UUID.class), row.getString("email")))
				.optional();
	}

	private static OffsetDateTime utc(Instant instant) {
		return instant.atOffset(ZoneOffset.UTC);
	}

	private static Instant instant(OffsetDateTime time) {
		return time == null ? null : time.toInstant();
	}
}
