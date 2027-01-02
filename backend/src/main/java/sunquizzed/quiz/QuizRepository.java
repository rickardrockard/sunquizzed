package sunquizzed.quiz;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import sunquizzed.media.MediaUsers;
import sunquizzed.questiontype.Asks;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The methods that take an owner see only its quizzes, or, for a null owner, those without one.
 * The others are for a quiz that such a method has just claimed.
 */
@Repository
class QuizRepository {

	/** The format of a stored design, see docs/adr/0028-the-studio-beside-todays-types.md. */
	private static final int FORMAT = 2;

	private final JdbcClient jdbc;
	private final JsonMapper json;

	QuizRepository(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	List<QuizSummary> list(UUID owner) {
		return jdbc.sql("""
				SELECT quiz.id, title, version, updated_at,
						count(question.id) FILTER (WHERE design -> 'asks' IS DISTINCT FROM '[]'::jsonb) AS question_count
				FROM quiz LEFT JOIN question ON question.quiz_id = quiz.id
				WHERE owner_id IS NOT DISTINCT FROM ?::uuid
				GROUP BY quiz.id
				ORDER BY updated_at DESC, quiz.id""")
				.param(owner)
				.query((row, number) -> new QuizSummary(row.getObject("id", UUID.class), row.getString("title"),
						row.getInt("version"), instant(row, "updated_at"), row.getInt("question_count")))
				.list();
	}

	/** By account: how many quizzes it has. */
	Map<UUID, Integer> countsByOwner() {
		var counts = new HashMap<UUID, Integer>();
		jdbc.sql("SELECT owner_id, count(*) AS quizzes FROM quiz WHERE owner_id IS NOT NULL GROUP BY owner_id")
				.query((RowCallbackHandler) row -> counts.put(row.getObject("owner_id", UUID.class),
						row.getInt("quizzes")));
		return counts;
	}

	/** Empty if there is no such quiz; its owner may be none. */
	Optional<Owner> ownerOf(UUID id) {
		return jdbc.sql("SELECT owner_id FROM quiz WHERE id = ?")
				.param(id)
				.query((row, number) -> new Owner(row.getObject("owner_id", UUID.class)))
				.optional();
	}

	record Owner(UUID account) {
	}

	/** Locks the owner's quiz until the transaction ends; false if the owner has no such quiz. */
	boolean lock(UUID id, UUID owner) {
		return !jdbc.sql("SELECT id FROM quiz WHERE id = ? AND owner_id IS NOT DISTINCT FROM ?::uuid FOR UPDATE")
				.params(id, owner)
				.query(UUID.class)
				.list()
				.isEmpty();
	}

	/** Reads the quiz first and then its questions. */
	Optional<Quiz> find(UUID id, UUID owner) {
		return jdbc.sql("""
				SELECT title, timing, playback, version, updated_at FROM quiz
				WHERE id = ? AND owner_id IS NOT DISTINCT FROM ?::uuid""")
				.params(id, owner)
				.query((row, number) -> new Quiz(id, row.getString("title"), timing(row),
						playback(row), row.getInt("version"),
						instant(row, "updated_at"), List.of()))
				.optional()
				.map(quiz -> new Quiz(quiz.id(), quiz.title(), quiz.timing(), quiz.playback(), quiz.version(), quiz.updatedAt(), questions(id)));
	}

	private List<Question> questions(UUID quizId) {
		return jdbc.sql("""
				SELECT id, timing, time_limit_seconds, reading_time_seconds, max_points, design
				FROM question WHERE quiz_id = ? ORDER BY position""")
				.param(quizId)
				.query((row, number) -> question(row))
				.list();
	}

	private Question question(ResultSet row) throws SQLException {
		UUID id = row.getObject("id", UUID.class);
		JsonNode design = json.readTree(row.getString("design"));
		// What is stored for the time and points of a page is nothing to tell of.
		if (Asks.isPage(design)) {
			return new Question(id, null, null, null, null, design);
		}
		return new Question(id, Optional.ofNullable(timing(row)), row.getInt("time_limit_seconds"),
				row.getInt("reading_time_seconds"), row.getInt("max_points"), design);
	}

	boolean exists(UUID id, UUID owner) {
		return jdbc.sql("SELECT EXISTS (SELECT FROM quiz WHERE id = ? AND owner_id IS NOT DISTINCT FROM ?::uuid)")
				.params(id, owner)
				.query(Boolean.class)
				.single();
	}

	/**
	 * How many quizzes the owner has. Until the transaction ends, others that ask for the same
	 * owner wait, so that they cannot pass a limit together.
	 */
	int countForUpdate(UUID owner) {
		jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended('quiz:' || ?, 0))")
				.param(owner.toString())
				.query((row, number) -> 0)
				.single();
		return jdbc.sql("SELECT count(*) FROM quiz WHERE owner_id = ?")
				.param(owner)
				.query(Integer.class)
				.single();
	}

	void insert(UUID id, String title, Instant now, UUID owner) {
		jdbc.sql("""
				INSERT INTO quiz (id, title, timing, version, updated_at, owner_id)
				VALUES (?, ?, ?, 1, ?, ?)""")
				.params(id, title, Timing.SPEED.code(), now.atOffset(ZoneOffset.UTC), owner)
				.update();
	}

	/**
	 * Returns false if there is no such quiz with that version. Waits for another transaction that
	 * is changing the quiz, and then looks at the version and the owner that it left.
	 */
	boolean raiseVersion(UUID id, int version, Instant now, UUID owner) {
		return jdbc.sql("""
				UPDATE quiz SET version = version + 1, updated_at = ?
				WHERE id = ? AND version = ? AND owner_id IS NOT DISTINCT FROM ?::uuid""")
				.params(now.atOffset(ZoneOffset.UTC), id, version, owner)
				.update() == 1;
	}

	/** Sets those that are not null. */
	void change(UUID id, String title, Timing timing, QuizCopy.Playback playback) {
		jdbc.sql("""
				UPDATE quiz SET title = coalesce(?, title), timing = coalesce(?, timing),
						playback = coalesce(?, playback)
				WHERE id = ?""")
				.params(title, code(timing), playback == null ? null : playback.code(), id)
				.update();
	}

	Timing timing(UUID id) {
		return jdbc.sql("SELECT timing FROM quiz WHERE id = ?").param(id).query((row, number) -> timing(row)).single();
	}

	/**
	 * Gives the questions that are worth {@code from} points {@code to} instead. Not those with points
	 * by number right, whose {@code maxPoints} is the last of those.
	 */
	void repoint(UUID quizId, int from, int to) {
		jdbc.sql("""
				UPDATE question SET max_points = ?
				WHERE quiz_id = ? AND max_points = ? AND design -> 'pointsByCount' IS NULL""")
				.params(to, quizId, from)
				.update();
	}

	/** Deletes the questions too. */
	void delete(UUID id) {
		jdbc.sql("DELETE FROM quiz WHERE id = ?").param(id).update();
	}

	/** Gives the quizzes without an owner to this one. */
	void takeOver(UUID owner) {
		jdbc.sql("UPDATE quiz SET owner_id = ? WHERE owner_id IS NULL").param(owner).update();
	}

	/** Deletes the owner's quizzes, with their questions. */
	void deleteAllOf(UUID owner) {
		jdbc.sql("DELETE FROM quiz WHERE owner_id = ?").param(owner).update();
	}

	/** How many questions and info pages the quiz has together. */
	int entryCount(UUID quizId) {
		return jdbc.sql("SELECT count(*) FROM question WHERE quiz_id = ?")
				.param(quizId)
				.query(Integer.class)
				.single();
	}

	List<UUID> questionIds(UUID quizId) {
		return jdbc.sql("SELECT id FROM question WHERE quiz_id = ?").param(quizId).query(UUID.class).list();
	}

	/** How large the stored questions are, see {@link SizeLimits}. Reads none of them into the app. */
	SizeLimits.Sizes sizes(UUID quizId) {
		return jdbc.sql("""
				SELECT coalesce(max(size), 0) AS largest, coalesce(sum(size), 0) AS total
				FROM (SELECT octet_length(design::text) AS size
						FROM question WHERE quiz_id = ?) AS sizes""")
				.param(quizId)
				.query((row, number) -> new SizeLimits.Sizes(row.getLong("largest"), row.getLong("total")))
				.single();
	}

	/** As {@link #sizes}, of one question. */
	long size(UUID questionId) {
		return jdbc.sql("SELECT octet_length(design::text) FROM question WHERE id = ?")
				.param(questionId)
				.query(Long.class)
				.optional()
				.orElse(0L);
	}

	/**
	 * Moves the question with this id, and those after it, one position on, so that one can be added
	 * before it. Only within a transaction that has claimed the quiz. Returns the position that is
	 * then free, or nothing, and moves nothing, if the quiz has no such question.
	 */
	Optional<Integer> makeRoomBefore(UUID quizId, UUID id) {
		Optional<Integer> position = jdbc.sql("SELECT position FROM question WHERE quiz_id = ? AND id = ?")
				.params(quizId, id)
				.query(Integer.class)
				.optional();
		// Two have the same position until the new one is there, which is checked at commit.
		position.ifPresent(free -> jdbc.sql("UPDATE question SET position = position + 1 WHERE quiz_id = ? AND position >= ?")
				.params(quizId, free)
				.update());
		return position;
	}

	/**
	 * Adds the question at a position that is free, or for a null position last. Returns false, and
	 * stores nothing, if the id is taken.
	 */
	boolean insertQuestion(UUID quizId, UUID id, Integer position, QuizService.NewQuestion question) {
		return jdbc.sql("""
				INSERT INTO question (id, quiz_id, position, timing, time_limit_seconds, reading_time_seconds,
						max_points, design, format)
				VALUES (:id, :quizId,
						coalesce(:position::integer,
								(SELECT coalesce(max(position), 0) + 1 FROM question WHERE quiz_id = :quizId)),
						:timing, :timeLimit, :readingTime, :maxPoints, :design::jsonb, :format)
				ON CONFLICT (id) DO NOTHING""")
				.param("id", id)
				.param("quizId", quizId)
				.param("position", position)
				.param("timing", code(question.timing()))
				.param("timeLimit", question.timeLimitSeconds())
				.param("readingTime", question.readingTimeSeconds())
				.param("maxPoints", question.maxPoints())
				.param("design", text(question.design()))
				.param("format", FORMAT)
				.update() == 1;
	}

	/** Replaces all but id and position. Returns false if the quiz has no such question. */
	boolean updateQuestion(UUID quizId, UUID id, QuizService.NewQuestion question) {
		return jdbc.sql("""
				UPDATE question
				SET timing = ?, time_limit_seconds = ?, reading_time_seconds = ?, max_points = ?, design = ?::jsonb
				WHERE quiz_id = ? AND id = ?""")
				.params(code(question.timing()), question.timeLimitSeconds(), question.readingTimeSeconds(),
						question.maxPoints(), text(question.design()), quizId, id)
				.update() == 1;
	}

	private String text(Object value) {
		return value == null ? null : json.writeValueAsString(value);
	}

	boolean deleteQuestion(UUID quizId, UUID id) {
		return jdbc.sql("DELETE FROM question WHERE quiz_id = ? AND id = ?").params(quizId, id).update() == 1;
	}

	/** @param order every question of the quiz, once */
	void reorder(UUID quizId, List<UUID> order) {
		for (int i = 0; i < order.size(); i++) {
			jdbc.sql("UPDATE question SET position = ? WHERE quiz_id = ? AND id = ?")
					.params(i + 1, quizId, order.get(i))
					.update();
		}
	}

	/** The quiz and its title for each of these questions. */
	Map<UUID, MediaUsers.Quiz> quizzesOf(Collection<UUID> questionIds) {
		var found = new HashMap<UUID, MediaUsers.Quiz>();
		if (!questionIds.isEmpty()) {
			jdbc.sql("""
					SELECT question.id AS question_id, quiz.id, title
					FROM question JOIN quiz ON quiz.id = question.quiz_id
					WHERE question.id IN (:ids)""")
					.param("ids", questionIds)
					.query((RowCallbackHandler) row -> found.put(row.getObject("question_id", UUID.class),
							new MediaUsers.Quiz(row.getObject("id", UUID.class), row.getString("title"))));
		}
		return found;
	}

	private static QuizCopy.Playback playback(ResultSet row) throws SQLException {
		return QuizCopy.Playback.valueOf(row.getString("playback").toUpperCase(Locale.ROOT));
	}

	private static String code(Timing timing) {
		return timing == null ? null : timing.code();
	}

	/** Null if the column is. The database allows only the codes. */
	private static Timing timing(ResultSet row) throws SQLException {
		String code = row.getString("timing");
		return code == null ? null : Timing.valueOf(code.toUpperCase(Locale.ROOT));
	}

	private static Instant instant(ResultSet row, String column) throws SQLException {
		return row.getObject(column, OffsetDateTime.class).toInstant();
	}
}
