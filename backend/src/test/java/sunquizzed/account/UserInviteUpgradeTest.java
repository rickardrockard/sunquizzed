package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.DriverManager;
import java.time.Instant;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.game.MutableClock;

/** An installation with users and invites from before users had any to give. */
class UserInviteUpgradeTest extends PostgresTest {

	private static final String TOKEN = "a".repeat(43);

	private static final FakeKeycloak keycloak = new FakeKeycloak();

	private static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	static {
		postgres.start();
		// The last migration before invites of users.
		Flyway.configure()
				.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
				.target("16")
				.load()
				.migrate();
		try (var connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
				postgres.getPassword()); var statement = connection.createStatement()) {
			statement.execute("""
					INSERT INTO account (id, subject, created_at)
					VALUES ('00000000-0000-0000-0000-000000000001', 'subject-anna', now())""");
			statement.execute("""
					INSERT INTO invite (id, email, token_hash, expires_at)
					VALUES (gen_random_uuid(), 'bo@example.com', sha256('%s'), now() + interval '1 day')"""
					.formatted(TOKEN));
		}
		catch (Exception failure) {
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
	void everyoneStartsWithNoneAndOldInvitesStillWork() {
		// The application runs on the system clock here, and so must the tokens.
		keycloak.now = Instant.now();
		var anna = new Browser(port(), keycloak, new MutableClock());
		anna.logIn("anna");

		assertThat(anna.get("/api/invites").body()).isEqualTo("{\"left\":0,\"invites\":[]}");
		assertThat(anna.change("POST", "/api/invites", null).body()).contains("no_invites_left");
		assertThat(jdbc.sql("SELECT invites FROM account").query(Integer.class).list()).containsExactly(0);

		var bo = new Browser(port(), keycloak, new MutableClock());
		assertThat(bo.change("POST", "/api/invite", "{\"token\":\"%s\"}".formatted(TOKEN)).body())
				.isEqualTo("{\"email\":\"bo@example.com\"}");
	}
}
