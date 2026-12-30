package sunquizzed;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Starts the whole application against a real PostgreSQL. The connection is handed over in the
 * same variables that production uses, so the tests also cover that mapping.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
public abstract class PostgresTest {

	protected static final String IMAGE = "postgres:18.7-trixie";

	private final HttpClient http = HttpClient.newHttpClient();

	@LocalServerPort
	private int port;

	protected int port() {
		return port;
	}

	protected static void databaseSettings(DynamicPropertyRegistry registry, PostgreSQLContainer postgres) {
		registry.add("DB_HOST", postgres::getHost);
		registry.add("DB_PORT", () -> postgres.getMappedPort(PostgreSQLContainer.POSTGRESQL_PORT));
		registry.add("DB_NAME", postgres::getDatabaseName);
		registry.add("DB_USER", postgres::getUsername);
		registry.add("DB_PASSWORD", postgres::getPassword);
	}

	protected HttpResponse<String> get(String path) throws IOException, InterruptedException {
		return send(request("GET", path, null));
	}

	/** A request with a JSON body, or with none if {@code json} is null. */
	protected HttpRequest.Builder request(String method, String path, String json) {
		var builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
				.timeout(Duration.ofSeconds(15));
		if (json == null) {
			return builder.method(method, HttpRequest.BodyPublishers.noBody());
		}
		return builder.header("Content-Type", "application/json")
				.method(method, HttpRequest.BodyPublishers.ofString(json));
	}

	protected HttpResponse<String> send(HttpRequest.Builder request) throws IOException, InterruptedException {
		return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
	}
}
