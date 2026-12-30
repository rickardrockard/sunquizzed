package sunquizzed;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
@DirtiesContext
class DatabaseOutageTest extends PostgresTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	/**
	 * A paused database keeps connections open but never answers, which is harder to detect than a
	 * refused connection. Each request has a time limit, so a hanging probe fails the test.
	 */
	@Test
	void readinessFollowsTheDatabaseWhileLivenessStaysUp() throws Exception {
		assertThat(get("/actuator/health/readiness").statusCode()).isEqualTo(200);

		var docker = postgres.getDockerClient();
		docker.pauseContainerCmd(postgres.getContainerId()).exec();
		try {
			assertThat(get("/actuator/health/readiness").statusCode()).isEqualTo(503);
			assertThat(get("/actuator/health/liveness").statusCode()).isEqualTo(200);

			var info = get("/api/info");
			assertThat(info.statusCode()).isEqualTo(503);
			assertThat(info.headers().firstValue("content-type")).hasValue("application/problem+json");
			assertThat(info.body()).doesNotContain("jdbc", "Exception", "app_info");
		}
		finally {
			docker.unpauseContainerCmd(postgres.getContainerId()).exec();
		}

		assertThat(get("/actuator/health/readiness").statusCode()).isEqualTo(200);
	}
}
