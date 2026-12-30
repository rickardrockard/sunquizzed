package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.net.http.WebSocketHandshakeException;
import java.time.Clock;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletionException;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import sunquizzed.PostgresTest;
import sunquizzed.account.TestHost;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The application as it runs behind a proxy, with {@code PUBLIC_URL} set. The tests connect from
 * this machine, which is trusted like a proxy.
 */
@Testcontainers
class BehindProxyTest extends PostgresTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void settings(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
		TestHost.settings(registry);
		registry.add("PUBLIC_URL", () -> "https://Quiz.example.com/");
	}

	/** Whether the WebSocket opens for a page of this origin, with these headers from the proxy. */
	private boolean connects(String origin, String... headers) {
		var builder = HttpClient.newHttpClient().newWebSocketBuilder().header("Origin", origin);
		for (int i = 0; i < headers.length; i += 2) {
			builder.header(headers[i], headers[i + 1]);
		}
		try {
			builder.buildAsync(URI.create("ws://localhost:" + port() + "/api/live"), new WebSocket.Listener() {
			}).join().abort();
			return true;
		}
		catch (CompletionException refused) {
			assertThat(refused).hasCauseInstanceOf(WebSocketHandshakeException.class);
			return false;
		}
	}

	/** What the logged-in host sends, once {@code tellsOnlyTheHostThePublicAddress} has logged in. */
	private TestHost host;

	@Autowired
	private Clock clock;

	@Autowired
	private JdbcClient jdbc;

	private JsonNode post(String path, String body, String... headers) throws Exception {
		var request = request("POST", path, body);
		if (host != null && (path.startsWith("/api/quizzes") || path.equals("/api/games"))) {
			request.headers(host.headers());
		}
		if (headers.length > 0) {
			request.headers(headers);
		}
		var response = send(request);
		var json = JSON.readTree(response.body());
		assertThat(response.statusCode()).as(response.body()).isLessThan(500);
		return json;
	}

	@Test
	void letsPagesOfThePublicAddressAndOfTheSameOriginConnect() {
		assertThat(connects("https://quiz.example.com")).isTrue();
		assertThat(connects("http://localhost:" + port())).isTrue();
		assertThat(connects("https://other.example.com")).isFalse();
		assertThat(connects("http://quiz.example.com")).isFalse();
		assertThat(connects("https://quiz.example.com:8443")).isFalse();
	}

	@Test
	void takesTheSchemeAndPortFromTheProxy() {
		String origin = "https://localhost:8443";
		assertThat(connects(origin)).isFalse();
		assertThat(connects(origin, "X-Forwarded-Proto", "https", "X-Forwarded-Port", "8443")).isTrue();
		// Without a port, that of the scheme.
		assertThat(connects("https://localhost", "X-Forwarded-Proto", "https")).isTrue();
	}

	@Test
	void countsWrongPinsByTheClientAddressFromTheProxy() throws Exception {
		String join = "{\"joinId\":\"%s\",\"nickname\":\"Bo\"}".formatted(UUID.randomUUID());
		for (int i = 0; i < PinThrottle.LIMIT; i++) {
			assertThat(post("/api/games/nogame/players", join, "X-Forwarded-For", "203.0.113.1").path("code")
					.asString()).isEqualTo("game_not_found");
		}

		assertThat(post("/api/games/nogame/players", join, "X-Forwarded-For", "203.0.113.1").path("code").asString())
				.isEqualTo("too_many_attempts");
		assertThat(post("/api/games/nogame/players", join, "X-Forwarded-For", "203.0.113.2").path("code").asString())
				.isEqualTo("game_not_found");
	}

	@Test
	void tellsOnlyTheHostThePublicAddress() throws Exception {
		// With https, registration is closed until the administrator chooses (ADR 0023).
		jdbc.sql("INSERT INTO registration (https, mode) VALUES (true, 'open')").update();
		host = TestHost.logIn(port(), clock);
		String quiz = post("/api/quizzes", "{\"title\":\"Q\"}").path("id").asString();
		post("/api/quizzes/" + quiz + "/questions?version=1", """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":1000,
				 "design":{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"?"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"A"},
				    {"id":"b","block":"text","text":"B"}]}]],
				  "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"many","right":["a"]}]}}""".formatted(UUID.randomUUID()));
		JsonNode game = post("/api/games", JSON.writeValueAsString(Map.of("quizId", quiz)));
		JsonNode player = post("/api/games/" + game.path("pin").asString() + "/players",
				JSON.writeValueAsString(Map.of("joinId", UUID.randomUUID(), "nickname", "Bo")));

		try (var host = LiveClient.subscribed(port(), game.path("token").asString());
				var bo = LiveClient.subscribed(port(), player.path("token").asString())) {
			JsonNode hostState = host.state();
			assertThat(hostState.path("publicUrl").asString()).isEqualTo("https://quiz.example.com");
			assertThat(hostState.path("role").asString()).isEqualTo("host");
			assertThat(bo.state().has("publicUrl")).isFalse();
		}
	}
}
