package sunquizzed.media;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class MediaRepository {

	/** A stored file. */
	record Row(String name, String label, long bytes, Integer width, Integer height) {
	}

	private final JdbcClient jdbc;

	MediaRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** Before the file is in the folder. */
	void insert(Row file, UUID owner, Instant now) {
		jdbc.sql("""
				INSERT INTO media (name, owner_id, label, bytes, width, height, created_at)
				VALUES (?, ?, ?, ?, ?, ?, ?)""")
				.params(file.name(), owner, file.label(), file.bytes(), file.width(), file.height(),
						now.atOffset(ZoneOffset.UTC))
				.update();
	}

	void ready(String name) {
		jdbc.sql("UPDATE media SET ready = true WHERE name = ?").param(name).update();
	}

	/** The files that never became ready, begun before this time. */
	List<String> unfinished(Instant before) {
		return jdbc.sql("SELECT name FROM media WHERE NOT ready AND created_at < ?")
				.param(before.atOffset(ZoneOffset.UTC))
				.query(String.class)
				.list();
	}

	/** The bytes of all files, everyone's. */
	long totalBytes() {
		return jdbc.sql("SELECT coalesce(sum(bytes), 0) FROM media").query(Long.class).single();
	}

	/** The bytes of the owner's files. */
	long bytesOf(UUID owner) {
		return jdbc.sql("SELECT coalesce(sum(bytes), 0) FROM media WHERE owner_id = ?")
				.param(owner)
				.query(Long.class)
				.single();
	}

	/** By account: how many files it has, and their bytes. */
	Map<UUID, OwnedFiles.Totals> totalsByOwner() {
		var totals = new HashMap<UUID, OwnedFiles.Totals>();
		jdbc.sql("""
				SELECT owner_id, count(*) AS files, sum(bytes) AS bytes FROM media
				WHERE owner_id IS NOT NULL AND ready GROUP BY owner_id""")
				.query((RowCallbackHandler) row -> totals.put(row.getObject("owner_id", UUID.class),
						new OwnedFiles.Totals(row.getInt("files"), row.getLong("bytes"))));
		return totals;
	}

	/** Empty if there is no such file, or it has no owner. */
	Optional<UUID> ownerOf(String name) {
		return jdbc.sql("SELECT owner_id FROM media WHERE name = ? AND owner_id IS NOT NULL")
				.param(name)
				.query(UUID.class)
				.optional();
	}

	boolean isReady(String name) {
		return jdbc.sql("SELECT count(*) FROM media WHERE name = ? AND ready")
				.param(name)
				.query(Integer.class)
				.single() > 0;
	}

	/** The owner's files, largest first. */
	List<Row> list(UUID owner) {
		return jdbc.sql("""
				SELECT name, label, bytes, width, height FROM media WHERE owner_id = ? AND ready
				ORDER BY bytes DESC, name""")
				.param(owner)
				.query((row, number) -> new Row(row.getString("name"), row.getString("label"), row.getLong("bytes"),
						row.getObject("width", Integer.class), row.getObject("height", Integer.class)))
				.list();
	}

	/** By file: the questions that use one of the owner's files. */
	Map<String, List<UUID>> usesOf(UUID owner) {
		var uses = new HashMap<String, List<UUID>>();
		jdbc.sql("""
				SELECT media_use.media, media_use.question_id
				FROM media_use JOIN media ON media.name = media_use.media
				WHERE media.owner_id = ?""")
				.param(owner)
				.query((RowCallbackHandler) row -> uses.computeIfAbsent(row.getString("media"), name -> new ArrayList<>())
						.add(row.getObject("question_id", UUID.class)));
		return uses;
	}

	/**
	 * Locks those of these that are the owner's until the transaction ends, in the order of their
	 * names, as {@link #release} does, so that two who want the same files wait for each other.
	 */
	void lockAll(Collection<String> names, UUID owner) {
		if (!names.isEmpty()) {
			jdbc.sql("""
					SELECT name FROM media WHERE name IN (:names) AND owner_id = :owner AND ready
					ORDER BY name FOR NO KEY UPDATE""")
					.param("names", names)
					.param("owner", owner)
					.query()
					.listOfRows();
		}
	}

	/** The owner's file, locked against deletion and other users until the transaction ends. */
	Optional<MediaLibrary.Size> lockForUse(String name, UUID owner) {
		return jdbc.sql("SELECT width, height FROM media WHERE name = ? AND owner_id = ? AND ready FOR NO KEY UPDATE")
				.params(name, owner)
				.query((row, number) -> new MediaLibrary.Size(row.getObject("width", Integer.class),
						row.getObject("height", Integer.class)))
				.optional();
	}

	void setUses(UUID questionId, Collection<String> names) {
		jdbc.sql("DELETE FROM media_use WHERE question_id = ?").param(questionId).update();
		new HashSet<>(names).forEach(name -> {
			jdbc.sql("INSERT INTO media_use (question_id, media) VALUES (?, ?)").params(questionId, name).update();
			jdbc.sql("UPDATE media SET doomed = false WHERE name = ?").param(name).update();
		});
	}

	/**
	 * Ends the uses by these questions, and marks the files that are then unused. The files are
	 * locked first, so that of two deletions that share one, the later sees what the earlier did.
	 */
	void release(Collection<UUID> questionIds) {
		if (questionIds.isEmpty()) {
			return;
		}
		List<String> names = jdbc.sql("""
				SELECT name FROM media WHERE name IN (SELECT media FROM media_use WHERE question_id IN (:ids))
				ORDER BY name FOR NO KEY UPDATE""")
				.param("ids", questionIds)
				.query(String.class)
				.list();
		if (names.isEmpty()) {
			return;
		}
		jdbc.sql("DELETE FROM media_use WHERE question_id IN (:ids)").param("ids", questionIds).update();
		jdbc.sql("""
				UPDATE media SET doomed = true
				WHERE name IN (:names) AND NOT EXISTS (SELECT FROM media_use WHERE media_use.media = media.name)""")
				.param("names", names)
				.update();
	}

	/**
	 * The files that are to go, without their account or their questions, locked until the
	 * transaction ends. Rows that another transaction is at work on are left for another time.
	 */
	List<String> lockDoomed() {
		List<String> names = jdbc.sql("""
				SELECT name FROM media WHERE ready AND (doomed OR owner_id IS NULL) FOR UPDATE SKIP LOCKED""")
				.query(String.class)
				.list();
		if (names.isEmpty()) {
			return names;
		}
		// Looked at again, by a statement that sees what was committed before the rows were locked.
		return jdbc.sql("""
				SELECT name FROM media WHERE name IN (:names) AND (doomed OR owner_id IS NULL)
						AND NOT EXISTS (SELECT FROM media_use WHERE media_use.media = media.name)""")
				.param("names", names)
				.query(String.class)
				.list();
	}

	/** The owner's file, locked until the transaction ends; false if the owner has no such file. */
	boolean lockForDeletion(String name, UUID owner) {
		return !jdbc.sql("SELECT name FROM media WHERE name = ? AND owner_id = ? AND ready FOR UPDATE")
				.params(name, owner)
				.query(String.class)
				.list()
				.isEmpty();
	}

	boolean used(String name) {
		return jdbc.sql("SELECT EXISTS (SELECT FROM media_use WHERE media = ?)")
				.param(name)
				.query(Boolean.class)
				.single();
	}

	void delete(String name) {
		jdbc.sql("DELETE FROM media WHERE name = ?").param(name).update();
	}
}
