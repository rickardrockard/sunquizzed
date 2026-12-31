package sunquizzed.result;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** The tables of finished games. The methods that read take whose they are. */
@Repository
class ResultRepository {

	/** The format of the stored values. */
	private static final int FORMAT = 2;

	private static final TypeReference<List<FinishedGame.Question>> QUESTIONS = new TypeReference<>() {
	};
	private static final TypeReference<List<FinishedGame.Answered>> ANSWERS = new TypeReference<>() {
	};

	/** A game, as seen in the list of what an account played. */
	record PlayedRow(UUID gameId, Instant finishedAt, String quizTitle, int place, int points, int playerCount,
			List<FinishedGame.Answered> answers, int questionsPlayed, int questionCount, UUID playedQuiz) {
	}

	/** The row of a result, as it is inserted. */
	private record Row(int number, UUID account_id, String nickname, int place, int points,
			List<FinishedGame.Answered> answers) {
	}

	private final JdbcClient jdbc;
	private final JsonMapper json;

	ResultRepository(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	/** Held by every saving until it commits. */
	void lockShared() {
		jdbc.sql("SELECT pg_advisory_xact_lock_shared(3, 0)").query().listOfRows();
	}

	/**
	 * Held by a deletion: it waits for the savings under way and holds off new ones, so that none
	 * refers to a copy of a quiz that the deletion finds unused.
	 */
	void lockExclusive() {
		jdbc.sql("SELECT pg_advisory_xact_lock(3, 0)").query().listOfRows();
	}

	/** The id of the copy of this version of the quiz, which is written if there is none. */
	UUID playedQuiz(FinishedGame game) {
		return jdbc.sql("""
				INSERT INTO played_quiz (id, quiz_id, version, title, questions, format)
				VALUES (?, ?, ?, ?, ?::jsonb, ?)
				ON CONFLICT (quiz_id, version) DO UPDATE SET version = excluded.version
				RETURNING id""")
				.params(UUID.randomUUID(), game.quizId(), game.version(), game.title(),
						json.writeValueAsString(game.questions()), FORMAT)
				.query(UUID.class)
				.single();
	}

	/** False, and nothing written, if the game is saved already. */
	boolean insertGame(FinishedGame game, UUID playedQuiz, UUID host) {
		return jdbc.sql("""
				INSERT INTO game (id, played_quiz_id, host_id, finished_at, questions_closed)
				VALUES (?, ?, ?, ?, ?)
				ON CONFLICT (id) DO NOTHING""")
				.params(game.id(), playedQuiz, host, game.finishedAt().atOffset(ZoneOffset.UTC),
						game.questionsClosed())
				.update() == 1;
	}

	void insertResults(UUID gameId, List<FinishedGame.Player> players) {
		var rows = new ArrayList<Row>();
		for (FinishedGame.Player player : players) {
			rows.add(new Row(rows.size() + 1, player.account(), player.nickname(), player.place(), player.points(),
					player.answers()));
		}
		// One statement, however many played.
		jdbc.sql("""
				INSERT INTO game_result (game_id, number, account_id, nickname, place, points, answers, format)
				SELECT ?, number, account_id, nickname, place, points, answers, ?
				FROM jsonb_to_recordset(?::jsonb) AS sent (number integer, account_id uuid, nickname text,
						place integer, points integer, answers jsonb)""")
				.params(gameId, FORMAT, json.writeValueAsString(rows))
				.update();
	}

	/** Clears what a deleted account leaves, as ADR 0010 says. */
	void deleteAccount(UUID accountId) {
		// The guests of the games that it hosted.
		jdbc.sql("""
				UPDATE game_result SET nickname = NULL, answers = NULL
				WHERE account_id IS NULL AND game_id IN (SELECT id FROM game WHERE host_id = ?)""")
				.param(accountId)
				.update();
		jdbc.sql("UPDATE game SET host_id = NULL WHERE host_id = ?").param(accountId).update();
		jdbc.sql("UPDATE game_result SET account_id = NULL, nickname = NULL, answers = NULL WHERE account_id = ?")
				.param(accountId)
				.update();
		jdbc.sql("""
				DELETE FROM game WHERE host_id IS NULL AND NOT EXISTS
					(SELECT FROM game_result WHERE game_id = game.id AND account_id IS NOT NULL)""")
				.update();
		jdbc.sql("""
				DELETE FROM played_quiz WHERE NOT EXISTS
					(SELECT FROM game WHERE played_quiz_id = played_quiz.id)""")
				.update();
	}

	private static final String PLAYED = """
			SELECT game.id, finished_at, title, place, points, answers, questions_closed, played_quiz_id,
				jsonb_array_length(questions) AS question_count,
				(SELECT count(*) FROM game_result AS everyone WHERE everyone.game_id = game.id) AS player_count
			FROM game_result
			JOIN game ON game.id = game_result.game_id
			JOIN played_quiz ON played_quiz.id = game.played_quiz_id
			WHERE game_result.account_id = :account""";

	/** The latest first, at most {@code limit}; only those older than {@code before}, if given. */
	List<PlayedRow> played(UUID account, UUID before, int limit) {
		String older = before == null ? ""
				: " AND (finished_at, game.id) < (SELECT finished_at, id FROM game WHERE id = :before)";
		var query = jdbc.sql(PLAYED + older + " ORDER BY finished_at DESC, game.id DESC LIMIT :limit")
				.param("account", account)
				.param("limit", limit);
		if (before != null) {
			query = query.param("before", before);
		}
		return query.query(this::playedRow).list();
	}

	Optional<PlayedRow> playedGame(UUID account, UUID gameId) {
		return jdbc.sql(PLAYED + " AND game.id = :game")
				.param("account", account)
				.param("game", gameId)
				.query(this::playedRow)
				.optional();
	}

	boolean hasPlayed(UUID account, UUID gameId) {
		return jdbc.sql("SELECT EXISTS (SELECT FROM game_result WHERE account_id = ? AND game_id = ?)")
				.params(account, gameId)
				.query(Boolean.class)
				.single();
	}

	private static final String HOSTED = """
			SELECT game.id, finished_at, title, questions_closed,
				jsonb_array_length(questions) AS question_count,
				(SELECT count(*) FROM game_result WHERE game_id = game.id) AS player_count
			FROM game
			JOIN played_quiz ON played_quiz.id = game.played_quiz_id
			WHERE host_id = :host""";

	List<Results.Hosted> hosted(UUID host, UUID before, int limit) {
		String older = before == null ? ""
				: " AND (finished_at, game.id) < (SELECT finished_at, id FROM game WHERE id = :before)";
		var query = jdbc.sql(HOSTED + older + " ORDER BY finished_at DESC, game.id DESC LIMIT :limit")
				.param("host", host)
				.param("limit", limit);
		if (before != null) {
			query = query.param("before", before);
		}
		return query.query(ResultRepository::hostedRow).list();
	}

	Optional<Results.Hosted> hostedGame(UUID host, UUID gameId) {
		return jdbc.sql(HOSTED + " AND game.id = :game")
				.param("host", host)
				.param("game", gameId)
				.query(ResultRepository::hostedRow)
				.optional();
	}

	/** By place, and in the order of joining within one. */
	List<Results.HostedPlayer> players(UUID gameId, UUID viewer) {
		return jdbc.sql("""
				SELECT place, nickname, points, account_id FROM game_result
				WHERE game_id = ? ORDER BY place, number""")
				.param(gameId)
				.query((row, number) -> new Results.HostedPlayer(row.getInt("place"), row.getString("nickname"),
						row.getInt("points"),
						viewer.equals(row.getObject("account_id", UUID.class)) ? true : null))
				.list();
	}

	/** The answers of each player of a game whose answers are kept. */
	List<List<FinishedGame.Answered>> answers(UUID gameId) {
		return jdbc.sql("SELECT answers FROM game_result WHERE game_id = ? AND answers IS NOT NULL ORDER BY number")
				.param(gameId)
				.query((row, number) -> json.readValue(row.getString("answers"), ANSWERS))
				.list();
	}

	/** The id of the copy of the quiz that a game played. */
	UUID playedQuizOf(UUID gameId) {
		return jdbc.sql("SELECT played_quiz_id FROM game WHERE id = ?").param(gameId).query(UUID.class).single();
	}

	List<FinishedGame.Question> questions(UUID playedQuiz) {
		return json.readValue(jdbc.sql("SELECT questions FROM played_quiz WHERE id = ?")
				.param(playedQuiz)
				.query(String.class)
				.single(), QUESTIONS);
	}

	private PlayedRow playedRow(ResultSet row, int number) throws SQLException {
		return new PlayedRow(row.getObject("id", UUID.class), finished(row), row.getString("title"),
				row.getInt("place"), row.getInt("points"), row.getInt("player_count"),
				json.readValue(row.getString("answers"), ANSWERS), row.getInt("questions_closed"),
				row.getInt("question_count"), row.getObject("played_quiz_id", UUID.class));
	}

	private static Results.Hosted hostedRow(ResultSet row, int number) throws SQLException {
		return new Results.Hosted(row.getObject("id", UUID.class), finished(row), row.getString("title"),
				row.getInt("player_count"), row.getInt("questions_closed"), row.getInt("question_count"));
	}

	private static Instant finished(ResultSet row) throws SQLException {
		return row.getObject("finished_at", OffsetDateTime.class).toInstant();
	}
}
