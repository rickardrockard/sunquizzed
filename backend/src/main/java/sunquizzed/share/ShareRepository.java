package sunquizzed.share;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.questiontype.Judging;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.quiz.Which;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Repository
class ShareRepository {

	/** A share without its questions. */
	record Share(UUID id, UUID account, UUID quizId, String readyId, String language, boolean smallIslands,
			int version, String title, int questionCount, boolean open, Instant createdAt, int runs, int finished) {
	}

	/** A place on the scoreboard. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Row(int rank, int number, String nickname, int points) {
	}

	private static final String SHARE = """
			SELECT s.id, s.account_id, s.quiz_id, s.ready_id, s.language, s.small_islands, s.version, s.title,
				jsonb_array_length(s.questions) AS question_count, s.open, s.created_at,
				(SELECT count(*) FROM share_run r WHERE r.share_id = s.id AND NOT r.removed) AS runs,
				(SELECT count(*) FROM share_run r WHERE r.share_id = s.id AND NOT r.removed
					AND r.finished_at IS NOT NULL) AS finished
			FROM share s""";

	/** The finished runs of a share, ranked: ties share the rank of the first of them. */
	private static final String RANKED = """
			SELECT rank() OVER (ORDER BY points DESC) AS rank, number, nickname, points, finished_at
			FROM share_run WHERE share_id = ? AND finished_at IS NOT NULL AND NOT removed""";

	private final JdbcClient jdbc;
	private final JsonMapper json;

	ShareRepository(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	void insert(UUID id, UUID account, Which which, int version, String title, List<Asked> questions,
			List<QuizCopy.Page> pages, Set<String> files, Instant now) {
		jdbc.sql("""
				INSERT INTO share (id, account_id, quiz_id, ready_id, language, small_islands, version, title,
					questions, pages, open, last_number, created_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, true, 0, ?)""")
				.params(id, account, which.quizId(), which.readyId(), which.language(), which.smallIslands(), version, title,
						json.writeValueAsString(questions), json.writeValueAsString(pages), time(now))
				.update();
		files.forEach(file -> jdbc.sql("INSERT INTO share_file (share_id, name) VALUES (?, ?)")
				.params(id, file)
				.update());
	}

	int count(UUID account) {
		return jdbc.sql("SELECT count(*) FROM share WHERE account_id = ?")
				.param(account)
				.query(Integer.class)
				.single();
	}

	Optional<Share> find(UUID id) {
		return jdbc.sql(SHARE + " WHERE s.id = ?").param(id).query((row, n) -> share(row)).optional();
	}

	/** Newest first. */
	List<Share> list(UUID account) {
		return jdbc.sql(SHARE + " WHERE s.account_id = ? ORDER BY s.created_at DESC, s.id")
				.param(account)
				.query((row, n) -> share(row))
				.list();
	}

	/** The designs of the info pages that stand after so many questions, in order. */
	List<JsonNode> pages(UUID share, int after) {
		return jdbc.sql("""
				SELECT (p.page -> 'design')::text
				FROM share s CROSS JOIN LATERAL jsonb_array_elements(s.pages) WITH ORDINALITY AS p (page, n)
				WHERE s.id = ? AND (p.page ->> 'after')::integer = ?
				ORDER BY p.n""")
				.params(share, after)
				.query(String.class)
				.list()
				.stream()
				.map(json::readTree)
				.toList();
	}

	/** @param number from 1: PostgreSQL would take 0 for the last question */
	Asked question(UUID share, int number) {
		return json.readValue(jdbc.sql("SELECT (questions -> ?)::text FROM share WHERE id = ?")
				.params(number - 1, share)
				.query(String.class)
				.single(), Asked.class);
	}

	/** Locks the share for a new run, and returns its number. Nothing if there is no such share. */
	Optional<Integer> nextNumber(UUID share) {
		return jdbc.sql("UPDATE share SET last_number = last_number + 1 WHERE id = ? RETURNING last_number")
				.param(share)
				.query(Integer.class)
				.optional();
	}

	boolean open(UUID id, UUID account, boolean open) {
		return jdbc.sql("UPDATE share SET open = ? WHERE id = ? AND account_id = ?")
				.params(open, id, account)
				.update() == 1;
	}

	void delete(UUID id, UUID account) {
		jdbc.sql("DELETE FROM share WHERE id = ? AND account_id = ?").params(id, account).update();
	}

	void remove(UUID share, int number) {
		jdbc.sql("UPDATE share_run SET removed = true WHERE share_id = ? AND number = ?").params(share, number).update();
	}

	Set<String> files() {
		return jdbc.sql("SELECT DISTINCT name FROM share_file")
				.query(String.class)
				.list()
				.stream()
				.collect(Collectors.toSet());
	}

	/** The token of the run that the account, or else the guest with this join id, has. */
	Optional<Existing> existing(UUID share, UUID account, UUID joinId) {
		String by = account != null ? "account_id" : "join_id";
		return jdbc.sql("SELECT token, removed FROM share_run WHERE share_id = ? AND " + by + " = ?")
				.params(share, account != null ? account : joinId)
				.query((row, n) -> new Existing(row.getString("token"), row.getBoolean("removed")))
				.optional();
	}

	record Existing(String token, boolean removed) {
	}

	int runs(UUID share) {
		return jdbc.sql("SELECT count(*) FROM share_run WHERE share_id = ?")
				.param(share)
				.query(Integer.class)
				.single();
	}

	boolean nicknameTaken(UUID share, String key) {
		return jdbc.sql("SELECT count(*) FROM share_run WHERE share_id = ? AND nickname_key = ?")
				.params(share, key)
				.query(Integer.class)
				.single() > 0;
	}

	void insert(Run run, String token, UUID joinId, String nicknameKey) {
		jdbc.sql("""
				INSERT INTO share_run (share_id, number, account_id, join_id, token, nickname, nickname_key, removed,
					question, state, page, step, since, opened_at, scores, points, used_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, false, ?, ?, ?, ?, ?, ?, '[]'::jsonb, 0, ?)""")
				.params(run.share, run.number, run.account, joinId, token, run.nickname, nicknameKey, run.question,
						run.phase.name(), run.page, run.step, time(run.since), time(run.openedAt), time(run.since))
				.update();
	}

	/** The run of the token, locked until the transaction ends. */
	Optional<Run> lock(UUID share, String token) {
		return jdbc.sql("SELECT * FROM share_run WHERE share_id = ? AND token = ? FOR UPDATE")
				.params(share, token)
				.query((row, n) -> run(row))
				.optional();
	}

	void save(Run run, Instant used) {
		jdbc.sql("""
				UPDATE share_run SET question = ?, state = ?, page = ?, step = ?, since = ?, opened_at = ?,
					answer = ?::jsonb, answer_elapsed_ms = ?, answer_step = ?, draft = ?::jsonb,
					draft_after = ?, result = ?::jsonb, scores = ?::jsonb, points = ?, finished_at = ?, used_at = ?
				WHERE share_id = ? AND number = ?""")
				.params(run.question, run.phase.name(), run.page, run.step, time(run.since), time(run.openedAt),
						run.answer == null ? null : json.writeValueAsString(run.answer.value()),
						run.answer == null ? null : run.answer.elapsedMillis(),
						run.answer == null ? null : run.answer.step(),
						run.draft == null ? null : json.writeValueAsString(run.draft),
						time(run.draftAfter),
						run.result == null ? null : json.writeValueAsString(run.result),
						json.writeValueAsString(run.scores), run.points, time(run.finishedAt), time(used),
						run.share, run.number)
				.update();
	}

	List<Row> board(UUID share, int most) {
		return jdbc.sql("SELECT * FROM (" + RANKED + ") ranked ORDER BY rank, finished_at, number LIMIT ?")
				.params(share, most)
				.query((row, n) -> row(row))
				.list();
	}

	/** The place of the run of this token, if it has finished. */
	Optional<Row> place(UUID share, String token) {
		return jdbc.sql("SELECT * FROM (" + RANKED + ") ranked"
				+ " WHERE number = (SELECT number FROM share_run WHERE share_id = ? AND token = ?)")
				.params(share, share, token)
				.query((row, n) -> row(row))
				.optional();
	}

	/** The account's runs keep their places and points, without name. Their tokens end. */
	void forget(UUID account) {
		jdbc.sql("""
				UPDATE share_run SET nickname = NULL, nickname_key = NULL, join_id = NULL,
					token = gen_random_uuid()::text
				WHERE account_id = ?""")
				.param(account)
				.update();
	}

	void deleteUnfinished(Instant unusedSince) {
		jdbc.sql("DELETE FROM share_run WHERE finished_at IS NULL AND used_at < ?")
				.param(time(unusedSince))
				.update();
	}

	private static Row row(ResultSet row) throws SQLException {
		return new Row(row.getInt("rank"), row.getInt("number"), row.getString("nickname"), row.getInt("points"));
	}

	private static Share share(ResultSet row) throws SQLException {
		return new Share(row.getObject("id", UUID.class), row.getObject("account_id", UUID.class),
				row.getObject("quiz_id", UUID.class), row.getString("ready_id"), row.getString("language"),
				row.getBoolean("small_islands"), row.getInt("version"), row.getString("title"),
				row.getInt("question_count"), row.getBoolean("open"), instant(row, "created_at"),
				row.getInt("runs"), row.getInt("finished"));
	}

	private Run run(ResultSet row) throws SQLException {
		var run = new Run();
		run.share = row.getObject("share_id", UUID.class);
		run.number = row.getInt("number");
		run.account = row.getObject("account_id", UUID.class);
		run.nickname = row.getString("nickname");
		run.removed = row.getBoolean("removed");
		run.question = row.getInt("question");
		run.phase = Run.Phase.valueOf(row.getString("state"));
		run.page = row.getInt("page");
		run.step = row.getInt("step");
		run.since = instant(row, "since");
		run.openedAt = instant(row, "opened_at");
		String answer = row.getString("answer");
		if (answer != null) {
			run.answer = new Run.Sent(json.readTree(answer), row.getLong("answer_elapsed_ms"), row.getInt("answer_step"));
		}
		String draft = row.getString("draft");
		if (draft != null) {
			run.draft = json.readTree(draft);
		}
		run.draftAfter = instant(row, "draft_after");
		String result = row.getString("result");
		if (result != null) {
			run.result = json.readValue(result, Judging.Judged.class);
		}
		run.scores = new ArrayList<>(json.readValue(row.getString("scores"), new TypeReference<List<Run.Score>>() {
		}));
		run.points = row.getInt("points");
		run.finishedAt = instant(row, "finished_at");
		return run;
	}

	private static Timestamp time(Instant instant) {
		return instant == null ? null : Timestamp.from(instant);
	}

	private static Instant instant(ResultSet row, String column) throws SQLException {
		Timestamp time = row.getTimestamp(column);
		return time == null ? null : time.toInstant();
	}
}
