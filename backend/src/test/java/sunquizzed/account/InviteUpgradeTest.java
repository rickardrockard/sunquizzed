package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.DriverManager;
import java.sql.SQLException;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.game.MutableClock;

/** An account made before invites, in a database that the start brings up to date. */
class InviteUpgradeTest extends PostgresTest {

	private static final FakeKeycloak keycloak = new FakeKeycloak();

	private static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	static {
		postgres.start();
		// The last migration before invites.
		Flyway.configure()
				.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
				.target("15")
				.load()
				.migrate();
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var statement = connection.createStatement()) {
			statement.execute("""
					INSERT INTO account (id, subject, created_at)
					VALUES ('00000000-0000-0000-0000-000000000001', 'subject-anna', now())""");
			statement.execute("INSERT INTO registration (https, mode) VALUES (false, 'closed')");
		}
		catch (SQLException failure) {
			throw new IllegalStateException(failure);
		}
	}

	@Autowired
	private JdbcClient jdbc;

	@DynamicPropertySource
	static void settings(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
		registry.add("KEYCLOAK_URL", keycloak::address);
		registry.add("KEYCLOAK_CLIENT_SECRET", () -> FakeKeycloak.SECRET);
	}

	@Test
	void theAccountLogsInToTheSameAccount() {
		// The application runs on the system clock here, and so must the tokens.
		keycloak.now = java.time.Instant.now();
		var anna = new Browser(port(), keycloak, new MutableClock());

		anna.logIn("anna");

		assertThat(jdbc.sql("SELECT id::text || ' ' || coalesce(email, '-') FROM account")
				.query(String.class)
				.list()).containsExactly("00000000-0000-0000-0000-000000000001 -");
	}
}
