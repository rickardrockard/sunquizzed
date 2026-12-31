package sunquizzed.result;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;

/** The script of README.md, run by the same psql as in the stack, on the current schema. */
@Testcontainers
class LostAccountsScriptTest {

	private static final String ANNA = "00000000-0000-0000-0000-00000000000a";
	private static final String BO = "00000000-0000-0000-0000-00000000000b";

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:18.7-trixie")
			.withDatabaseName("sunquizzed")
			.withUsername("sunquizzed");

	@BeforeEach
	void database() throws Exception {
		postgres.copyFileToContainer(MountableFile.forHostPath("maintenance/lost-accounts.sql"), "/tmp/lost.sql");
		var flyway = Flyway.configure()
				.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
				.cleanDisabled(false)
				.load();
		flyway.clean();
		flyway.migrate();
		psql("postgres", "DROP DATABASE IF EXISTS keycloak");
		psql("postgres", "CREATE DATABASE keycloak");
		psql("keycloak", "CREATE TABLE realm (id text, name text); CREATE TABLE user_entity (id text, realm_id text);"
				+ "INSERT INTO realm VALUES ('r', 'sunquizzed'); INSERT INTO user_entity VALUES ('bo', 'r')");
		// Anna's user is gone. Both played in each other's game, with a guest; one game is Anna's alone.
		sql("""
				INSERT INTO account VALUES ('%1$s', 'anna', 'Anna', now()), ('%2$s', 'bo', 'Bo', now());
				INSERT INTO quiz VALUES (gen_random_uuid(), 'Anna''s', 1, now(), '%1$s', 'speed');
				INSERT INTO quiz VALUES (gen_random_uuid(), 'Bo''s', 1, now(), '%2$s', 'speed');
				INSERT INTO played_quiz VALUES
					('00000000-0000-0000-0000-000000000001', gen_random_uuid(), 1, 'shared', '[]', 1),
					('00000000-0000-0000-0000-000000000002', gen_random_uuid(), 1, 'alone', '[]', 1);
				INSERT INTO game VALUES
					('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', '%1$s', now(), 1),
					('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000001', '%2$s', now(), 1),
					('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000002', '%1$s', now(), 1);
				INSERT INTO game_result VALUES
					('00000000-0000-0000-0000-0000000000a1', 1, '%2$s', 'Bo', 1, 9, '[]', 1),
					('00000000-0000-0000-0000-0000000000a1', 2, NULL, 'Guest', 2, 5, '[]', 1),
					('00000000-0000-0000-0000-0000000000b1', 1, '%1$s', 'Anna', 1, 9, '[]', 1),
					('00000000-0000-0000-0000-0000000000b1', 2, NULL, 'Guest', 2, 5, '[]', 1),
					('00000000-0000-0000-0000-0000000000a2', 1, NULL, 'Guest', 1, 5, '[]', 1)
				""".formatted(ANNA, BO));
	}

	@Test
	void listsWithoutRemovingAnything() throws Exception {
		var listed = run();

		assertThat(listed.getExitCode()).as(listed.getStderr()).isZero();
		assertThat(listed.getStdout()).contains("anna", "Nothing is removed").doesNotContain("bo ");
		assertThat(rows("SELECT subject FROM account ORDER BY 1")).containsExactly("anna", "bo");
		assertThat(rows("SELECT count(*) FROM game")).containsExactly("3");
		assertThat(rows("SELECT count(*) FROM quiz")).containsExactly("2");
	}

	@ParameterizedTest
	@ValueSource(strings = { "no", "false", "0", "", "YES", "yes please" })
	void onlyYesRemoves(String value) throws Exception {
		var listed = run("-v", "remove=" + value);

		assertThat(listed.getExitCode()).as(listed.getStderr()).isZero();
		assertThat(listed.getStdout()).contains("Nothing is removed");
		assertThat(rows("SELECT count(*) FROM account")).containsExactly("2");
		assertThat(rows("SELECT count(*) FROM game")).containsExactly("3");
	}

	@Test
	void removesWithTheSavedResultsAsForADeletedAccount() throws Exception {
		var removed = run("-v", "remove=yes");

		assertThat(removed.getExitCode()).as(removed.getStderr()).isZero();
		assertThat(rows("SELECT subject FROM account")).containsExactly("bo");
		assertThat(rows("SELECT title FROM quiz")).containsExactly("Bo's");
		// Anna's game with Bo stays without a host and its guest's name; the one with guests only is gone.
		assertThat(rows("SELECT title FROM played_quiz")).containsExactly("shared");
		assertThat(rows("""
				SELECT concat_ws(':', right(game.id::text, 2), host_id IS NOT NULL, number, account_id IS NOT NULL,
					coalesce(nickname, '-'), points, answers IS NOT NULL)
				FROM game JOIN game_result ON game_id = game.id ORDER BY 1"""))
				.containsExactly("a1:f:1:t:Bo:9:t", "a1:f:2:f:-:5:f", "b1:t:1:f:-:9:f", "b1:t:2:f:Guest:5:t");
	}

	@Test
	void aRunningGameThatALostAccountIsInIsRemoved() throws Exception {
		sql("""
				INSERT INTO saved_game VALUES
					('00000000-0000-0000-0000-0000000000c1', now(), 1, '{}', '{"host":{"account":"%1$s"}}'),
					('00000000-0000-0000-0000-0000000000c2', now(), 1, '{}',
						'{"host":{"account":"%2$s"},"players":[{"account":"%1$s","nickname":"Anna"}]}'),
					('00000000-0000-0000-0000-0000000000c3', now(), 1, '{}', '{"host":{"account":"%2$s"}}')
				""".formatted(ANNA, BO));

		run();
		assertThat(rows("SELECT count(*) FROM saved_game")).containsExactly("3");
		var removed = run("-v", "remove=yes");

		assertThat(removed.getExitCode()).as(removed.getStderr()).isZero();
		assertThat(rows("SELECT right(id::text, 2) FROM saved_game")).containsExactly("c3");
	}

	@Test
	void doesNothingIfKeycloakHasNoUsers() throws Exception {
		psql("keycloak", "DELETE FROM user_entity");

		var refused = run("-v", "remove=yes");

		assertThat(refused.getExitCode()).isNotZero();
		assertThat(refused.getStderr()).contains("Keycloak has no users");
		assertThat(rows("SELECT count(*) FROM account")).containsExactly("2");
	}

	private static ExecResult run(String... options) throws IOException, InterruptedException {
		var command = new ArrayList<>(List.of("psql", "-U", "sunquizzed", "-d", "sunquizzed"));
		command.addAll(List.of(options));
		command.addAll(List.of("-f", "/tmp/lost.sql"));
		return postgres.execInContainer(command.toArray(String[]::new));
	}

	private static void psql(String database, String sql) throws IOException, InterruptedException {
		var result = postgres.execInContainer("psql", "-v", "ON_ERROR_STOP=1", "-U", "sunquizzed", "-d", database,
				"-c", sql);
		assertThat(result.getExitCode()).as(result.getStderr()).isZero();
	}

	private static Connection connect() throws SQLException {
		return DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
	}

	private static void sql(String sql) throws SQLException {
		try (var connection = connect(); var statement = connection.createStatement()) {
			statement.execute(sql);
		}
	}

	private static List<String> rows(String query) throws SQLException {
		try (var connection = connect(); var statement = connection.createStatement();
				var result = statement.executeQuery(query)) {
			var rows = new ArrayList<String>();
			while (result.next()) {
				rows.add(result.getString(1));
			}
			return rows;
		}
	}
}
