package sunquizzed;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.apache.coyote.AbstractProtocol;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.tomcat.TomcatWebServer;
import org.springframework.boot.web.server.servlet.context.ServletWebServerApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

@Testcontainers
class ApiTest extends PostgresTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@Autowired
	private JdbcClient jdbc;

	@Autowired
	private ServletWebServerApplicationContext context;

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	@Test
	void infoReturnsTheWelcomeMessageFromTheDatabase() throws Exception {
		var response = get("/api/info");

		assertThat(response.statusCode()).isEqualTo(200);
		assertThat(response.headers().firstValue("content-type")).hasValue("application/json");
		assertThat(response.body()).isEqualTo("{\"message\":\"Welcome to Sunquizzed\"}");
	}

	@Test
	void all800PlayersOfAMomentMayWaitToBeTakenUp() {
		var connector = ((TomcatWebServer) context.getWebServer()).getTomcat().getConnector();

		assertThat(((AbstractProtocol<?>) connector.getProtocolHandler()).getAcceptCount()).isGreaterThanOrEqualTo(800);
	}

	@Test
	void appInfoCannotHoldASecondRow() {
		assertThatThrownBy(() -> jdbc.sql("INSERT INTO app_info (message) VALUES ('second')").update())
				.isInstanceOf(DataIntegrityViolationException.class);
	}

	@Test
	void unknownPathIsAProblem() throws Exception {
		var response = get("/api/nothing");

		assertThat(response.statusCode()).isEqualTo(404);
		assertThat(response.headers().firstValue("content-type")).hasValue("application/problem+json");
	}

	@Test
	void bothProbesAreUp() throws Exception {
		for (String probe : new String[] { "liveness", "readiness" }) {
			var response = get("/actuator/health/" + probe);

			assertThat(response.statusCode()).as(probe).isEqualTo(200);
			assertThat(response.body()).as(probe).contains("\"status\":\"UP\"");
		}
	}
}
