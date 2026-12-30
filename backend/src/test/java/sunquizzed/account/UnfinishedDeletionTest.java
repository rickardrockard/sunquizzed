package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.SunquizzedApplication;
import sunquizzed.game.MutableClock;

/**
 * Deletions that the backend did not finish. A second application on the same database is the backend
 * after a restart: it has only what was committed.
 */
class UnfinishedDeletionTest extends AccountTest {

	@Test
	void afterAStopBeforeKeycloakTheUserIsDeletedAtStart() {
		// The same is left behind as by a stop right after the commit: the mark, and the user.
		keycloak.deleteStatus = 500;
		var anna = deleteAccount();
		assertThat(keycloak.deleted).isEmpty();
		assertThat(marked()).containsExactly(anna.subject());
		keycloak.deleteStatus = 204;

		// Only the start can do it: the next try is an hour away.
		var restarted = restart("1h");
		try {
			awaitNoMarks();
		}
		finally {
			restarted.close();
		}
		assertThat(keycloak.deleted).containsExactly(anna.subject());
	}

	@Test
	void afterAStopAfterKeycloakTheMarkIsClearedAtStart() {
		jdbc.sql("""
				CREATE FUNCTION keep_mark() RETURNS trigger LANGUAGE plpgsql
				AS $$ BEGIN RAISE EXCEPTION 'stopped'; END $$""").update();
		Browser.User anna;
		try {
			jdbc.sql("""
					CREATE TRIGGER keep_mark BEFORE DELETE ON keycloak_deletion
					FOR EACH ROW EXECUTE FUNCTION keep_mark()""").update();
			anna = deleteAccount();
		}
		finally {
			jdbc.sql("DROP FUNCTION keep_mark CASCADE").update();
		}
		assertThat(keycloak.deleted).containsExactly(anna.subject());
		assertThat(marked()).containsExactly(anna.subject());
		// Keycloak has no such user any more.
		keycloak.deleteStatus = 404;

		var restarted = restart("1h");
		try {
			awaitNoMarks();
		}
		finally {
			restarted.close();
		}
	}

	@Test
	void withKeycloakDownTheRestartedBackendKeepsTryingAndRefusesTheUser() {
		keycloak.deleteStatus = 500;
		var anna = deleteAccount();

		var restarted = restart("100ms");
		try {
			keycloak.now = Instant.now();
			var browser = new Browser(Integer.parseInt(restarted.getEnvironment().getProperty("local.server.port")),
					keycloak, new MutableClock());
			var response = browser.returnWith(browser.callback(browser.startLogin(), anna));
			assertThat(response.headers().firstValue("location")).hasValue("/?login=failed");
			assertThat(jdbc.sql("SELECT count(*) FROM account").query(Long.class).single()).isZero();
			assertThat(marked()).containsExactly(anna.subject());

			keycloak.deleteStatus = 204;

			awaitNoMarks();
		}
		finally {
			restarted.close();
		}
		assertThat(keycloak.deleted).containsExactly(anna.subject());
	}

	/** A user logs in and deletes the account. */
	private Browser.User deleteAccount() {
		var anna = Browser.User.of("anna-" + UUID.randomUUID());
		var browser = browser();
		browser.returnWith(browser.callback(browser.startLogin(), anna));
		assertThat(browser.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
		return anna;
	}

	private static ConfigurableApplicationContext restart(String retry) {
		PostgreSQLContainer database = postgres;
		return new SpringApplicationBuilder(SunquizzedApplication.class).run("--server.port=0",
				"--DB_HOST=" + database.getHost(),
				"--DB_PORT=" + database.getMappedPort(PostgreSQLContainer.POSTGRESQL_PORT),
				"--DB_NAME=" + database.getDatabaseName(), "--DB_USER=" + database.getUsername(),
				"--DB_PASSWORD=" + database.getPassword(), "--KEYCLOAK_URL=" + keycloak.address(),
				"--KEYCLOAK_CLIENT_SECRET=" + FakeKeycloak.SECRET, "--sunquizzed.deletion-retry=" + retry);
	}

	private List<String> marked() {
		return jdbc.sql("SELECT subject FROM keycloak_deletion").query(String.class).list();
	}

	private void awaitNoMarks() {
		long until = System.nanoTime() + Duration.ofSeconds(10).toNanos();
		while (!marked().isEmpty()) {
			assertThat(System.nanoTime()).as("the deletion is finished").isLessThan(until);
			Thread.onSpinWait();
		}
	}
}
