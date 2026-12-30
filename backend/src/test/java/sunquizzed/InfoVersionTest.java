package sunquizzed;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
@TestPropertySource(properties = "SUNQUIZZED_VERSION=test version, commit 0000000")
class InfoVersionTest extends PostgresTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	@Test
	void infoSaysWhichVersionTheImageWasBuiltAs() throws Exception {
		assertThat(get("/api/info").body()).contains("\"version\":\"test version, commit 0000000\"");
	}
}
