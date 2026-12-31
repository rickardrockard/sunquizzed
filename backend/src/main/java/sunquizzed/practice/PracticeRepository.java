package sunquizzed.practice;

import sunquizzed.quiz.Which;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonUnwrapped;

@Repository
class PracticeRepository {

	/** A best result in the list of them, with the quiz that it is of. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Listed(UUID quizId, String readyId, Boolean smallIslands, @JsonUnwrapped Result result) {
	}

	private final JdbcClient jdbc;

	PracticeRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/**
	 * Keeps the result if it is the first, of a newer version, or better: most points, then most
	 * right. One statement, so that of results that arrive at once the best stays. The row of the
	 * quiz is locked in any case, until the transaction ends.
	 *
	 * <p>The version of a ready-made quiz is no count, so that any other one than the stored is the
	 * newer.
	 *
	 * @return whether it was kept
	 */
	boolean keep(UUID account, Which which, int version, Result result) {
		return jdbc.sql("""
				INSERT INTO practice_best AS old (account_id, quiz_id, ready_id, small_islands, version,
						right_parts, parts, points, max_points, at)
				VALUES (:account, :quiz::uuid, :ready::text, :islands, :version, :right, :parts, :points, :max, :at)
				ON CONFLICT (account_id, quiz_id, ready_id, small_islands) DO UPDATE
				SET version = excluded.version, right_parts = excluded.right_parts, parts = excluded.parts,
						points = excluded.points, max_points = excluded.max_points, at = excluded.at
				WHERE CASE WHEN old.quiz_id IS NULL THEN excluded.version <> old.version
							ELSE excluded.version > old.version END
						OR excluded.version = old.version
							AND (excluded.points, excluded.right_parts) > (old.points, old.right_parts)""")
				.param("account", account)
				.param("quiz", which.quizId())
				.param("ready", which.readyId())
				.param("islands", which.smallIslands())
				.param("version", version)
				.param("right", result.right())
				.param("parts", result.parts())
				.param("points", result.points())
				.param("max", result.maxPoints())
				.param("at", result.at().atOffset(ZoneOffset.UTC))
				.update() == 1;
	}

	Optional<Result> find(UUID account, Which which) {
		return jdbc.sql("""
				SELECT right_parts, parts, points, max_points, at FROM practice_best
				WHERE account_id = :account AND quiz_id IS NOT DISTINCT FROM :quiz::uuid
						AND ready_id IS NOT DISTINCT FROM :ready::text AND small_islands = :islands""")
				.param("account", account)
				.param("quiz", which.quizId())
				.param("ready", which.readyId())
				.param("islands", which.smallIslands())
				.query((row, number) -> result(row))
				.optional();
	}

	/** The account's, the latest first. */
	List<Listed> list(UUID account) {
		return jdbc.sql("""
				SELECT quiz_id, ready_id, small_islands, right_parts, parts, points, max_points, at
				FROM practice_best WHERE account_id = ? ORDER BY at DESC, quiz_id, ready_id, small_islands""")
				.param(account)
				.query((row, number) -> {
					String ready = row.getString("ready_id");
					return new Listed(row.getObject("quiz_id", UUID.class), ready,
							ready == null ? null : row.getBoolean("small_islands"), result(row));
				})
				.list();
	}

	private static Result result(ResultSet row) throws SQLException {
		return new Result(row.getInt("right_parts"), row.getInt("parts"), row.getInt("points"),
				row.getInt("max_points"), row.getObject("at", OffsetDateTime.class).toInstant());
	}
}
