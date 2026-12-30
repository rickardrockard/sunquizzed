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

	/** The format of the stored blocks, see docs/adr/0006-question-types-by-id.md. */
	private static final int FORMAT = 1;

	private final JdbcClient jdbc;
	private final JsonMapper json;

	QuestionTypeRepository(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	/** The start of a query for {@link ListedType}; its first parameter is who is asking. */
	private static final String LISTED = """
			SELECT id, name, blocks, hidden, coalesce(owner_id = ?, false) AS own FROM question_type
			""";

	/** Every type, hidden ones too, oldest first. */
	List<ListedType> list(UUID account) {
		return jdbc.sql(LISTED + "ORDER BY created_at, id")
				.param(account)
				.query((row, number) -> listed(row))
				.list();
	}

	Optional<ListedType> find(UUID id, UUID account) {
		return jdbc.sql(LISTED + "WHERE id = ?")
				.params(account, id)
				.query((row, number) -> listed(row))
				.optional();
	}

	/** The type with these blocks and settings, which must exist. */
	ListedType findEqual(String blocks, UUID account) {
		return jdbc.sql(LISTED + "WHERE md5(blocks::text) = md5(?::jsonb::text)")
				.params(account, blocks)
				.query((row, number) -> listed(row))
				.single();
	}

	Optional<ListedType> findEqualIfAny(String blocks, UUID account) {
		return jdbc.sql(LISTED + "WHERE md5(blocks::text) = md5(?::jsonb::text)")
				.params(account, blocks)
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
	boolean insert(UUID id, String name, String blocks, Instant now, UUID owner) {
		return jdbc.sql("""
				INSERT INTO question_type (id, name, blocks, format, created_at, owner_id)
				VALUES (?, ?, ?::jsonb, ?, ?, ?)
				ON CONFLICT ((md5(blocks::text))) DO NOTHING""")
				.params(id, name, blocks, FORMAT, now.atOffset(ZoneOffset.UTC), owner)
				.update() == 1;
	}

	/**
	 * If the equal type is hidden, shows it under this name and maker. A built-in type, which only
	 * the administrator can hide, keeps its name and gets no maker.
	 */
	void showAgain(String blocks, String name, UUID owner) {
		jdbc.sql("""
				UPDATE question_type SET hidden = false, name = CASE WHEN built_in THEN name ELSE ? END,
						owner_id = CASE WHEN built_in THEN NULL ELSE ?::uuid END
				WHERE md5(blocks::text) = md5(?::jsonb::text) AND hidden""")
				.params(name, owner, blocks)
				.update();
	}

	/** A type as stored, with its maker's account or null. */
	record Made(QuestionType type, boolean hidden, boolean builtIn, UUID owner) {
	}

	private static final String MADE = "SELECT id, name, blocks, hidden, built_in, owner_id FROM question_type ";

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
		return new Made(type(row), row.getBoolean("hidden"), row.getBoolean("built_in"),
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

	Optional<QuestionType> find(UUID id) {
		return jdbc.sql("SELECT id, name, blocks FROM question_type WHERE id = ?")
				.param(id)
				.query((row, number) -> type(row))
				.optional();
	}

	private ListedType listed(ResultSet row) throws SQLException {
		QuestionType type = type(row);
		return new ListedType(type.id(), type.name(), row.getBoolean("own"), row.getBoolean("hidden"), type.content(),
				type.input(), type.scoring());
	}

	private QuestionType type(ResultSet row) throws SQLException {
		JsonNode blocks = json.readTree(row.getString("blocks"));
		return new QuestionType(row.getObject("id", UUID.class), row.getString("name"),
				blocks.path("content").valueStream().toList(), blocks.path("input"), blocks.path("scoring"));
	}
}
