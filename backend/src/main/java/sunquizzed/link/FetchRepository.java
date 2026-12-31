package sunquizzed.link;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * Fetches, and the setting. What changes a fetch that goes on only does so while it has not ended,
 * as its owner or the administrator may end it at any moment.
 */
@Repository
class FetchRepository {

	private static final String COLUMNS = "id, account_id, video, kind, clip_from, clip_to, state, percent, title,"
			+ " seconds, file, code, max, quality, in_metube, readded, added_at, retry_at, created_at, ended_at";

	private final JdbcClient jdbc;

	FetchRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	boolean enabled() {
		return jdbc.sql("SELECT enabled FROM metube").query(Boolean.class).single();
	}

	void enable(boolean enabled) {
		jdbc.sql("UPDATE metube SET enabled = ?").param(enabled).update();
	}

	boolean keepsFiles() {
		return jdbc.sql("SELECT keeps_files FROM metube").query(Boolean.class).single();
	}

	void keepsFiles(boolean keeps) {
		jdbc.sql("UPDATE metube SET keeps_files = ?").param(keeps).update();
	}

	void insert(UUID id, UUID account, String video, boolean sound, Double from, Double to, Instant now) {
		jdbc.sql("""
				INSERT INTO link_fetch (id, account_id, video, kind, clip_from, clip_to, state, quality, in_metube,
					readded, created_at, removed)
				VALUES (?, ?, ?, ?, ?, ?, 'waiting', ?, false, false, ?, false)""")
				.params(id, account, video, sound ? "sound" : "video", from, to, sound ? "best" : "720", time(now))
				.update();
	}

	/** How many of the account's have not ended. */
	int underWay(UUID account) {
		return jdbc.sql("SELECT count(*) FROM link_fetch WHERE account_id = ? AND ended_at IS NULL")
				.param(account)
				.query(Integer.class)
				.single();
	}

	int createdSince(UUID account, Instant since) {
		return jdbc.sql("SELECT count(*) FROM link_fetch WHERE account_id = ? AND created_at > ?")
				.params(account, time(since))
				.query(Integer.class)
				.single();
	}

	/** The account's list, newest first. */
	List<Fetch> list(UUID account, Instant endedSince) {
		return jdbc.sql("SELECT " + COLUMNS + " FROM link_fetch WHERE account_id = ? AND NOT removed"
				+ " AND (ended_at IS NULL OR ended_at > ?) ORDER BY created_at DESC, id")
				.params(account, time(endedSince))
				.query((row, number) -> fetch(row))
				.list();
	}

	/** Those that there is still something to do with, oldest first. */
	List<Fetch> open() {
		return jdbc.sql("SELECT " + COLUMNS
				+ " FROM link_fetch WHERE ended_at IS NULL OR in_metube ORDER BY created_at, id")
				.query((row, number) -> fetch(row))
				.list();
	}

	Optional<Fetch> find(UUID id) {
		return jdbc.sql("SELECT " + COLUMNS + " FROM link_fetch WHERE id = ?")
				.param(id)
				.query((row, number) -> fetch(row))
				.optional();
	}

	/** Takes it off the owner's list, and stops it if it goes on. */
	void remove(UUID id, UUID account, Instant now) {
		jdbc.sql("""
				UPDATE link_fetch SET removed = true, ended_at = coalesce(ended_at, ?),
					state = CASE WHEN ended_at IS NULL THEN 'failed' ELSE state END
				WHERE id = ? AND account_id = ?""")
				.params(time(now), id, account)
				.update();
	}

	boolean fail(UUID id, String code, Integer max, Instant now) {
		return jdbc.sql("UPDATE link_fetch SET state = 'failed', code = ?, max = ?, ended_at = ?"
				+ " WHERE id = ? AND ended_at IS NULL")
				.params(code, max, time(now), id)
				.update() > 0;
	}

	boolean done(UUID id, Instant now) {
		return jdbc.sql("UPDATE link_fetch SET state = 'done', ended_at = ? WHERE id = ? AND ended_at IS NULL")
				.params(time(now), id)
				.update() > 0;
	}

	void progress(UUID id, String state, Integer percent) {
		jdbc.sql("UPDATE link_fetch SET state = ?, percent = ? WHERE id = ? AND ended_at IS NULL")
				.params(state, percent, id)
				.update();
	}

	void describe(UUID id, String title, Integer seconds) {
		jdbc.sql("UPDATE link_fetch SET title = ?, seconds = ? WHERE id = ?").params(title, seconds, id).update();
	}

	/** @return false if it has ended, and takes no file */
	boolean file(UUID id, String file) {
		return jdbc.sql("UPDATE link_fetch SET file = ? WHERE id = ? AND ended_at IS NULL")
				.params(file, id)
				.update() > 0;
	}

	/** Before MeTube is asked: from now on it may hold a copy. */
	void adding(UUID id, Instant now) {
		jdbc.sql("UPDATE link_fetch SET in_metube = true, added_at = coalesce(added_at, ?), retry_at = NULL"
				+ " WHERE id = ?")
				.params(time(now), id)
				.update();
	}

	/** MeTube holds nothing of it: to be added again no earlier than then, if it goes on. */
	void out(UUID id, Instant retryAt) {
		jdbc.sql("UPDATE link_fetch SET in_metube = false, retry_at = ? WHERE id = ?")
				.params(time(retryAt), id)
				.update();
	}

	void readded(UUID id) {
		jdbc.sql("UPDATE link_fetch SET readded = true WHERE id = ?").param(id).update();
	}

	void quality(UUID id, String quality) {
		jdbc.sql("UPDATE link_fetch SET quality = ? WHERE id = ?").params(quality, id).update();
	}

	/** Rows that are on no list and count for no limit. */
	void forget(Instant before) {
		jdbc.sql("DELETE FROM link_fetch WHERE NOT in_metube AND ended_at < ? AND created_at < ?")
				.params(time(before), time(before))
				.update();
	}

	private static Timestamp time(Instant instant) {
		return instant == null ? null : Timestamp.from(instant);
	}

	private static Instant instant(ResultSet row, String column) throws SQLException {
		Timestamp time = row.getTimestamp(column);
		return time == null ? null : time.toInstant();
	}

	private static Fetch fetch(ResultSet row) throws SQLException {
		return new Fetch(row.getObject("id", UUID.class), row.getObject("account_id", UUID.class),
				row.getString("video"), row.getString("kind").equals("sound"),
				row.getObject("clip_from", Double.class), row.getObject("clip_to", Double.class),
				row.getString("state"), row.getObject("percent", Integer.class), row.getString("title"),
				row.getObject("seconds", Integer.class), row.getString("file"), row.getString("code"),
				row.getObject("max", Integer.class), row.getString("quality"), row.getBoolean("in_metube"),
				row.getBoolean("readded"), instant(row, "added_at"), instant(row, "retry_at"),
				instant(row, "created_at"), instant(row, "ended_at"));
	}
}
