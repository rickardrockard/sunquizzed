package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import sunquizzed.PostgresTest;
import sunquizzed.account.TestHost;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** What the tests of live games over REST and a real WebSocket share. */
@Import(LiveTest.Time.class)
abstract class LiveTest extends PostgresTest {

	static final JsonMapper JSON = JsonMapper.builder().build();

	@TestConfiguration(proxyBeanMethods = false)
	static class Time {

		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock();
		}
	}

	@Autowired
	MutableClock clock;

	final java.util.List<LiveClient> clients = new java.util.ArrayList<>();

	@AfterEach
	void closeClients() {
		clients.forEach(LiveClient::close);
		// Lets the wrong PINs of one test be forgotten before the next.
		clock.advance(Duration.ofMinutes(1));
	}

	private TestHost host;

	@DynamicPropertySource
	static void keycloak(DynamicPropertyRegistry registry) {
		TestHost.settings(registry);
	}

	record OpenGame(String pin, String host) {
	}

	record Joiner(String joinId, String token) {
	}

	HttpResponse<String> call(String method, String path, String token, String body) throws Exception {
		HttpRequest.Builder request = request(method, path, body);
		if (token != null) {
			request.header("Game-Token", token);
		}
		// What a host does before there is a game: the rest is proven by a game token, or nothing.
		if (path.startsWith("/api/quizzes") || path.equals("/api/games")) {
			if (host == null) {
				host = TestHost.logIn(port(), clock);
			}
			request.headers(host.headers());
		}
		return send(request);
	}

	static JsonNode json(HttpResponse<String> response) {
		return JSON.readTree(response.body());
	}

	String quiz(int questions) throws Exception {
		var created = call("POST", "/api/quizzes", null, "{\"title\":\"Huvudstäder\"}");
		String id = json(created).path("id").asString();
		for (int version = 1; version <= questions; version++) {
			var added = call("POST", "/api/quizzes/" + id + "/questions?version=" + version, null, """
					{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":1000,
					 "design":{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"Capitals?"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"Oslo"},
				    {"id":"b","block":"text","text":"Bergen"}]}]],
				  "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"many","right":["a"]}]}}""".formatted(UUID.randomUUID()));
			assertThat(added.statusCode()).as(added.body()).isEqualTo(201);
		}
		return id;
	}

	HttpResponse<String> create(String quizId) throws Exception {
		return call("POST", "/api/games", null, "{\"quizId\":\"%s\"}".formatted(quizId));
	}

	OpenGame openGame() throws Exception {
		var response = create(quiz(2));
		assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
		return new OpenGame(json(response).path("pin").asString(), json(response).path("token").asString());
	}

	HttpResponse<String> join(String pin, String joinId, String nickname) throws Exception {
		return call("POST", "/api/games/" + pin + "/players", null,
				JSON.writeValueAsString(java.util.Map.of("joinId", joinId, "nickname", nickname)));
	}

	Joiner joined(OpenGame game, String nickname) throws Exception {
		String joinId = UUID.randomUUID().toString();
		var response = join(game.pin(), joinId, nickname);
		assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
		return new Joiner(joinId, json(response).path("token").asString());
	}

	LiveClient subscribed(String token) {
		var client = LiveClient.subscribed(port(), token);
		clients.add(client);
		return client;
	}

	LiveClient open() {
		var client = LiveClient.open(port());
		clients.add(client);
		return client;
	}
}
