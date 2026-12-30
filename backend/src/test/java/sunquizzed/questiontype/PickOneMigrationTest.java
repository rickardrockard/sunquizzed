package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** The migration that adds "pick one", on a database that already holds questions. */
@Testcontainers
class PickOneMigrationTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:18.7-trixie");

	@Test
	void existingTypesAndQuestionsStayAsTheyWere() throws SQLException {
		migrateTo("2");
		execute("""
				INSERT INTO quiz VALUES (gen_random_uuid(), 'q', 2, now())""");
		execute("""
				INSERT INTO question SELECT gen_random_uuid(), id, 0, '0d7835a3-52f2-4291-9a76-09498e903d3f', 20, 1000,
				 '{"content": [{"text": "?"}], "input": {}, "scoring": {"correct": ["a"]}}', 1 FROM quiz""");
		List<String> types = rows("SELECT t::text FROM question_type t ORDER BY created_at");
		List<String> questions = rows("SELECT q::text FROM question q");

		migrateTo("3");

		assertThat(rows("SELECT q::text FROM question q")).isEqualTo(questions);
		assertThat(rows("SELECT t::text FROM question_type t ORDER BY created_at")).hasSize(types.size() + 1)
				.startsWith(types.toArray(String[]::new));
		assertThat(rows("SELECT name FROM question_type ORDER BY created_at")).last().isEqualTo("Pick one");
	}

	private static void migrateTo(String version) {
		Flyway.configure()
				.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
				.target(version)
				.load()
				.migrate();
	}

	private static void execute(String sql) throws SQLException {
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var statement = connection.createStatement()) {
			statement.execute(sql);
		}
	}

	private static List<String> rows(String sql) throws SQLException {
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword());
				var statement = connection.createStatement();
				var result = statement.executeQuery(sql)) {
			var rows = new ArrayList<String>();
			while (result.next()) {
				rows.add(result.getString(1));
			}
			return rows;
		}
	}
}
