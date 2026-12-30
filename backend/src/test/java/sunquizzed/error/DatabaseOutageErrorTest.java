package sunquizzed.error;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.account.AccessRule;

/** Transactions that fail because of the database, at each stage. */
@Testcontainers
@DirtiesContext
@Import(DatabaseOutageErrorTest.Endpoints.class)
// Shorter than in production, so that a statement to a paused database gives up within the test.
@TestPropertySource(properties = "spring.datasource.hikari.data-source-properties.socketTimeout=3")
class DatabaseOutageErrorTest extends PostgresTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	/** Run by the transactional endpoints after their first statement. */
	private static volatile Runnable midTransaction = () -> {
	};

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	@Test
	void aTransactionThatCannotBeginIsUnavailable() throws Exception {
		midTransaction = () -> {
		};
		pause();
		try {
			assertUnavailable("/api/test/transaction");
		}
		finally {
			unpause();
		}
		assertThat(get("/api/test/transaction").statusCode()).isEqualTo(200);
	}

	@Test
	void aDatabaseThatStopsAnsweringMidTransactionIsUnavailable() throws Exception {
		midTransaction = this::pause;
		try {
			assertUnavailable("/api/test/transaction");
		}
		finally {
			unpause();
		}
	}

	@Test
	void aConnectionClosedByTheDatabaseIsUnavailable() throws Exception {
		midTransaction = this::terminateConnections;

		assertUnavailable("/api/test/transaction");
		assertUnavailable("/api/test/commit");
	}

	private void assertUnavailable(String path) throws Exception {
		assertProblem(get(path), 503, "Service Unavailable", "database_unavailable");
	}

	private void pause() {
		postgres.getDockerClient().pauseContainerCmd(postgres.getContainerId()).exec();
	}

	private void unpause() {
		postgres.getDockerClient().unpauseContainerCmd(postgres.getContainerId()).exec();
	}

	private void terminateConnections() {
		try {
			var result = postgres.execInContainer("psql", "-U", postgres.getUsername(), "-d",
					postgres.getDatabaseName(), "-c", "SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity"
							+ " WHERE datname = current_database() AND pid <> pg_backend_pid()");
			assertThat(result.getExitCode()).as(result.getStderr()).isZero();
		}
		catch (Exception exception) {
			throw new IllegalStateException(exception);
		}
	}

	@TestConfiguration(proxyBeanMethods = false)
	@Import(TransactionalController.class)
	static class Endpoints {

		@Bean
		List<AccessRule> testRules() {
			return List.of(AccessRule.open(null, "/api/test/**"));
		}
	}

	@RestController
	static class TransactionalController {

		private final JdbcClient jdbc;

		TransactionalController(JdbcClient jdbc) {
			this.jdbc = jdbc;
		}

		@Transactional
		@GetMapping("/api/test/transaction")
		public void transaction() {
			query();
			midTransaction.run();
			query();
		}

		/** Nothing runs after the interruption, so the failure comes from the commit. */
		@Transactional
		@GetMapping("/api/test/commit")
		public void commit() {
			query();
			midTransaction.run();
		}

		private void query() {
			jdbc.sql("SELECT message FROM app_info").query(String.class).single();
		}
	}
}
