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
	/** The format of a stored design, see docs/adr/0028-the-studio-beside-todays-types.md. */
	private static final int DESIGN_FORMAT = 2;

	private final JdbcClient jdbc;
	private final JsonMapper json;

	QuestionTypeRepository(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	/** The start of a query for {@link ListedType}; its first parameter is who is asking. */
	private static final String LISTED = """
			SELECT id, name, blocks, design, hidden, coalesce(owner_id = ?, false) AS own FROM question_type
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

	/** What makes a type: either blocks with their settings, or a layout with its key. */
	record Content(String blocks, String design, String key) {
	}

	/** True of the type with this content; each comparison with a null is not. */
	private static final String EQUAL = "(md5(blocks::text) = md5(?::jsonb::text) OR design_key = ?::text)";

	/** The type with this content, which must exist. */
	ListedType findEqual(Content content, UUID account) {
		return findEqualIfAny(content, account).orElseThrow();
	}

	Optional<ListedType> findEqualIfAny(Content content, UUID account) {
		return jdbc.sql(LISTED + "WHERE " + EQUAL)
				.params(account, content.blocks(), content.key())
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
				INSERT INTO question_type (id, name, blocks, design, design_key, format, created_at, owner_id)
				VALUES (?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?)
				ON CONFLICT DO NOTHING""")
				.params(id, name, content.blocks(), content.design(), content.key(),
						content.design() == null ? FORMAT : DESIGN_FORMAT, now.atOffset(ZoneOffset.UTC), owner)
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
				WHERE """ + EQUAL + " AND hidden")
				.params(name, owner, content.blocks(), content.key())
				.update();
	}

	/** A type as stored, with its maker's account or null. */
	record Made(Stored type, boolean hidden, boolean builtIn, UUID owner) {
	}

	private static final String MADE = "SELECT id, name, blocks, design, hidden, built_in, owner_id FROM question_type ";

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

	/** Whether the account may choose the type: built in, not hidden, or its own. */
	boolean isOffered(UUID id, UUID account) {
		return jdbc.sql("""
				SELECT EXISTS (SELECT FROM question_type
						WHERE id = ? AND (built_in OR NOT hidden OR owner_id = ?::uuid))""")
				.params(id, account)
				.query(Boolean.class)
				.single();
	}

	/** The type of blocks with this id; one with a design is none. */
	Optional<QuestionType> find(UUID id) {
		return jdbc.sql("SELECT id, name, blocks, design FROM question_type WHERE id = ? AND blocks IS NOT NULL")
				.param(id)
				.query((row, number) -> {
					Stored type = stored(row);
					return new QuestionType(type.id(), type.name(), type.content(), type.input(), type.scoring());
				})
				.optional();
	}

	private ListedType listed(ResultSet row) throws SQLException {
		Stored type = stored(row);
		return new ListedType(type.id(), type.name(), row.getBoolean("own"), row.getBoolean("hidden"), type.content(),
				type.input(), type.scoring(), type.design());
	}

	/** A type of either kind: without the values of the other. */
	record Stored(UUID id, String name, List<JsonNode> content, JsonNode input, JsonNode scoring, JsonNode design) {
	}

	private Stored stored(ResultSet row) throws SQLException {
		UUID id = row.getObject("id", UUID.class);
		String name = row.getString("name");
		String design = row.getString("design");
		if (design != null) {
			return new Stored(id, name, null, null, null, json.readTree(design));
		}
		JsonNode blocks = json.readTree(row.getString("blocks"));
		return new Stored(id, name, blocks.path("content").valueStream().toList(), blocks.path("input"),
				blocks.path("scoring"), null);
	}
}
