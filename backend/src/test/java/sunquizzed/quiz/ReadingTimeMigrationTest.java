package sunquizzed.quiz;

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

/** The migration that adds the reading time, on a database that already holds questions. */
@Testcontainers
class ReadingTimeMigrationTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:18.7-trixie");

	@Test
	void existingQuestionsGet3Seconds() throws SQLException {
		migrateTo("3");
		execute("INSERT INTO quiz VALUES (gen_random_uuid(), 'q', 3, now())");
		execute("""
				INSERT INTO question SELECT gen_random_uuid(), id, position,
				 '0d7835a3-52f2-4291-9a76-09498e903d3f', 20, 1000, '{}', 1
				 FROM quiz, generate_series(1, 2) AS position""");

		migrateTo("4");

		assertThat(rows("SELECT reading_time_seconds FROM question")).containsExactly("3", "3");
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
