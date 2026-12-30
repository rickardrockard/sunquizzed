package sunquizzed;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;

import org.apache.coyote.AbstractProtocol;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.tomcat.TomcatWebServer;
import org.springframework.boot.web.server.servlet.context.ServletWebServerApplicationContext;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.map.MapFiles;

@Testcontainers
class ApiTest extends PostgresTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@Autowired
	private JdbcClient jdbc;

	@Autowired
	private ServletWebServerApplicationContext context;

	@Autowired
	private MapFiles map;

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	@Test
	void infoReturnsTheWelcomeMessageFromTheDatabase() throws Exception {
		var response = get("/api/info");

		assertThat(response.statusCode()).isEqualTo(200);
		assertThat(response.headers().firstValue("content-type")).hasValue("application/json");
		assertThat(response.body())
				.isEqualTo("{\"message\":\"Welcome to Sunquizzed\",\"mapVersion\":\"" + map.version() + "\",\"version\":\"dev\"}");
	}

	@Test
	void theMapsFilesAreForAnyoneAndKeptForEver() throws Exception {
		for (String file : new String[] { "countries.json", "regions/SE.json", "regions.json", "places.json",
				"water.json" }) {
			var response = get("/api/map/" + map.version() + "/" + file);

			assertThat(response.statusCode()).as(file).isEqualTo(200);
			assertThat(response.headers().firstValue("content-type")).as(file).hasValue("application/json");
			assertThat(response.headers().allValues("cache-control")).as(file)
					.containsExactly("max-age=31536000, private, immutable");
			assertThat(response.body()).as(file).isEqualTo(
					new ClassPathResource("map/" + file).getContentAsString(StandardCharsets.UTF_8));
		}
	}

	@Test
	void anotherVersionOrAnUnknownFileOfTheMapIsNotFound() throws Exception {
		for (String path : new String[] { "0000000000000000/countries.json", map.version() + "/nothing.json",
				map.version() + "/regions/VA.json", map.version() + "/regions/nothing" }) {
			var response = get("/api/map/" + path);

			assertThat(response.statusCode()).as(path).isEqualTo(404);
			assertThat(response.body()).as(path).contains("\"code\":\"not_found\"");
			assertThat(response.headers().firstValue("cache-control").orElse("")).as(path)
					.doesNotContain("immutable");
		}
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
