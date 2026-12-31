package sunquizzed.questiontype;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Repository
class QuestionTypeRepository {

	/** The format of a stored design, see docs/adr/0028-the-studio-beside-todays-types.md. */
	private static final int FORMAT = 2;

	private final JdbcClient jdbc;
	private final JsonMapper json;

	QuestionTypeRepository(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	/** The start of a query for {@link ListedType}; its first parameter is who is asking. */
	private static final String LISTED = """
			SELECT id, name, design, hidden, coalesce(owner_id = ?, false) AS own FROM question_type
			""";

	/** How much of the layouts that others made is listed, in bytes as stored. */
	static final int MAX_LISTED_LAYOUT_BYTES = 4 * 1024 * 1024;

	/**
	 * Every type, hidden ones too, oldest first. Of the layouts that others made, only as many as
	 * fit in {@link #MAX_LISTED_LAYOUT_BYTES}, the smallest first, so that the answer stays bounded
	 * however many accounts there are.
	 */
	List<ListedType> list(UUID account) {
		return jdbc.sql(LISTED + """
				WHERE design IS NULL OR built_in OR owner_id = ?::uuid OR id IN (
						SELECT id FROM (
								SELECT id, sum(octet_length(design::text))
										OVER (ORDER BY octet_length(design::text), created_at, id) AS total
								FROM question_type
								WHERE design IS NOT NULL AND NOT built_in AND owner_id IS DISTINCT FROM ?::uuid) AS others
						WHERE total <= ?)
				ORDER BY created_at, id""")
				.params(account, account, account, MAX_LISTED_LAYOUT_BYTES)
				.query((row, number) -> listed(row))
				.list();
	}

	Optional<ListedType> find(UUID id, UUID account) {
		return jdbc.sql(LISTED + "WHERE id = ?")
				.params(account, id)
				.query((row, number) -> listed(row))
				.optional();
	}

	/** What makes a type: a layout, with what is the same for equal ones. */
	record Content(String design, String key) {
	}

	/** The type with this content, which must exist. */
	ListedType findEqual(Content content, UUID account) {
		return findEqualIfAny(content, account).orElseThrow();
	}

	Optional<ListedType> findEqualIfAny(Content content, UUID account) {
		return jdbc.sql(LISTED + "WHERE design_key = ?")
				.params(account, content.key())
				.query((row, number) -> listed(row))
				.optional();
	}

	/**
	 * How many types the owner has. Until the transaction ends, others that ask for the same owner
	 * wait, so that they cannot pass a limit together.
	 */
	int countForUpdate(UUID owner) {
		jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended('question_type:' || ?, 0))")
				.param(owner.toString())
				.query((row, number) -> 0)
				.single();
		return jdbc.sql("SELECT count(*) FROM question_type WHERE owner_id = ?")
				.param(owner)
				.query(Integer.class)
				.single();
	}

	/** Returns false, and stores nothing, if there is an equal type. */
	boolean insert(UUID id, String name, Content content, Instant now, UUID owner) {
		return jdbc.sql("""
				INSERT INTO question_type (id, name, design, design_key, format, created_at, owner_id)
				VALUES (?, ?, ?::jsonb, ?, ?, ?, ?)
				ON CONFLICT DO NOTHING""")
				.params(id, name, content.design(), content.key(), FORMAT, now.atOffset(ZoneOffset.UTC), owner)
				.update() == 1;
	}

	/**
	 * If the equal type is hidden, shows it under this name and maker. A built-in type, which only
	 * the administrator can hide, keeps its name and gets no maker.
	 */
	void showAgain(Content content, String name, UUID owner) {
		jdbc.sql("""
				UPDATE question_type SET hidden = false, name = CASE WHEN built_in THEN name ELSE ? END,
						owner_id = CASE WHEN built_in THEN NULL ELSE ?::uuid END
				WHERE design_key = ? AND hidden""")
				.params(name, owner, content.key())
				.update();
	}

	/** A type as stored, with its maker's account or null. */
	record Made(Stored type, boolean hidden, boolean builtIn, UUID owner) {
	}

	private static final String MADE = "SELECT id, name, design, hidden, built_in, owner_id FROM question_type ";

	/** Every type, oldest first. */
	List<Made> listAll() {
		return jdbc.sql(MADE + "ORDER BY created_at, id").query((row, number) -> made(row)).list();
	}

	Optional<Made> findWithMaker(UUID id) {
		return jdbc.sql(MADE + "WHERE id = ?").param(id).query((row, number) -> made(row)).optional();
	}

	/** Sets those that are not null, whoever made the type. */
	void changeAny(UUID id, String name, Boolean hidden) {
		jdbc.sql("UPDATE question_type SET name = coalesce(?, name), hidden = coalesce(?, hidden) WHERE id = ?")
				.params(name, hidden, id)
				.update();
	}

	private Made made(ResultSet row) throws SQLException {
		return new Made(stored(row), row.getBoolean("hidden"), row.getBoolean("built_in"),
				row.getObject("owner_id", UUID.class));
	}

	/** Sets those that are not null. Returns false if the owner has no such type. */
	boolean change(UUID id, String name, Boolean hidden, UUID owner) {
		return jdbc.sql("""
				UPDATE question_type SET name = coalesce(?, name), hidden = coalesce(?, hidden)
				WHERE id = ? AND owner_id = ?""")
				.params(name, hidden, id, owner)
				.update() == 1;
	}

	/** Returns false if the owner has no such type. A built-in type has no owner. */
	boolean delete(UUID id, UUID owner) {
		return jdbc.sql("DELETE FROM question_type WHERE id = ? AND owner_id = ? AND NOT built_in")
				.params(id, owner)
				.update() == 1;
	}

	/** Whoever made it, unless it is built in. */
	void deleteAny(UUID id) {
		jdbc.sql("DELETE FROM question_type WHERE id = ? AND NOT built_in").param(id).update();
	}

	private ListedType listed(ResultSet row) throws SQLException {
		Stored type = stored(row);
		return new ListedType(type.id(), type.name(), row.getBoolean("own"), row.getBoolean("hidden"), type.design());
	}

	record Stored(UUID id, String name, JsonNode design) {
	}

	private Stored stored(ResultSet row) throws SQLException {
		return new Stored(row.getObject("id", UUID.class), row.getString("name"),
				json.readTree(row.getString("design")));
	}
}
