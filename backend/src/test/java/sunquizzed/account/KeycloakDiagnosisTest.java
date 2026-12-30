package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.sun.net.httpserver.HttpServer;

/** What is said of each answer. The answers are those of Keycloak 26.8.4. */
class KeycloakDiagnosisTest {

	private static final String SECRET = "a-secret ${x} &=+";
	private static final String TOKEN = "POST /auth/realms/sunquizzed/protocol/openid-connect/token";
	private static final String ENDING = "DELETE /auth/admin/realms/sunquizzed/sessions/"
			+ KeycloakDiagnosis.NO_SESSION;
	private static final String BAD_CLIENT = "Invalid client or Invalid client credentials";

	private record Reply(int status, String body) {
	}

	private final Map<String, Reply> replies = new HashMap<>();
	private HttpServer server;
	private String address;

	@BeforeEach
	void startKeycloak() throws IOException {
		server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
		server.createContext("/", exchange -> {
			var reply = replies.getOrDefault(exchange.getRequestMethod() + " " + exchange.getRequestURI().getPath(),
					new Reply(404, "<html>Resource not found</html>"));
			byte[] body = reply.body().getBytes(StandardCharsets.UTF_8);
			exchange.sendResponseHeaders(reply.status(), body.length);
			exchange.getResponseBody().write(body);
			exchange.close();
		});
		server.start();
		address = "http://localhost:" + server.getAddress().getPort();
		replies.put("GET /auth/realms/master", new Reply(200, "{\"realm\":\"master\"}"));
		replies.put("GET /auth/realms/sunquizzed", new Reply(200, "{\"realm\":\"sunquizzed\"}"));
		replies.put(TOKEN, new Reply(200, "{\"access_token\":\"t\"}"));
		replies.put(ENDING, new Reply(404, "{}"));
		replies.put("GET /auth/admin/realms/sunquizzed", new Reply(200, "{\"bruteForceProtected\":true}"));
	}

	@AfterEach
	void stopKeycloak() {
		server.stop(0);
	}

	private KeycloakDiagnosis.Fault fault(String url, String secret) {
		var fault = new KeycloakDiagnosis(url, "sunquizzed", secret).diagnose().orElseThrow();
		assertThat(fault.line()).doesNotContain("a-secret").doesNotContain("\n");
		return fault;
	}

	private String answered() {
		var fault = fault(address, SECRET);
		assertThat(fault.silent()).isFalse();
		return fault.line();
	}

	private void refuses(int status, String error, String description) {
		replies.put(TOKEN, new Reply(status,
				"{\"error\":\"%s\",\"error_description\":\"%s\"}".formatted(error, description)));
	}

	@Test
	void anotherRealmIsAskedForAndNamed() {
		var diagnosis = new KeycloakDiagnosis(address, "quiz-test", SECRET);
		assertThat(diagnosis.diagnose().orElseThrow().line()).contains("no realm quiz-test");

		replies.put("GET /auth/realms/quiz-test", new Reply(200, "{\"realm\":\"quiz-test\"}"));
		replies.put("POST /auth/realms/quiz-test/protocol/openid-connect/token",
				new Reply(200, "{\"access_token\":\"t\"}"));
		replies.put("DELETE /auth/admin/realms/quiz-test/sessions/" + KeycloakDiagnosis.NO_SESSION,
				new Reply(404, "{}"));
		replies.put("GET /auth/admin/realms/quiz-test", new Reply(200, "{\"bruteForceProtected\":true}"));
		assertThat(diagnosis.diagnose()).isEmpty();
	}

	@Test
	void nothingIsWrong() {
		assertThat(new KeycloakDiagnosis(address, "sunquizzed", SECRET).diagnose()).isEmpty();
	}

	@Test
	void settingsThatCannotWork() {
		assertThat(fault(address, "").line()).contains("KEYCLOAK_CLIENT_SECRET is not set");
		assertThat(fault(address + "/auth", SECRET).line()).contains("remove /auth");
		assertThat(fault("keycloak:8080", SECRET).line()).contains("not an address");
		assertThat(fault("http://my_keycloak:8080", SECRET).line()).contains("may not contain _");
	}

	@Test
	void noAnswer() throws IOException {
		int closed;
		try (var socket = new ServerSocket(0)) {
			closed = socket.getLocalPort();
		}
		var refused = fault("http://user:a-secret@localhost:" + closed, SECRET);
		assertThat(refused.silent()).isTrue();
		assertThat(refused.line()).contains("cannot be reached at http://localhost:" + closed, "connection failed");

		assertThat(fault("http://no-such-host.invalid", SECRET).line()).contains("there is no such host");

		replies.put("GET /auth/realms/sunquizzed", new Reply(503, ""));
		assertThat(fault(address, SECRET)).satisfies(starting -> {
			assertThat(starting.silent()).isTrue();
			assertThat(starting.line()).contains("status 503");
		});
	}

	@Test
	void theRealmIsNotThere() {
		replies.remove("GET /auth/realms/sunquizzed");
		assertThat(answered()).contains("no realm sunquizzed", "--import-realm");
	}

	@Test
	void keycloakHasNoAuthPath() {
		replies.clear();
		replies.put("GET /realms/master", new Reply(200, "{\"realm\":\"master\"}"));
		assertThat(answered()).contains("set KC_HTTP_RELATIVE_PATH=/auth");
	}

	@Test
	void somethingElseAnswers() {
		replies.clear();
		assertThat(answered()).contains("is not the realm of Keycloak", "status 404");
		replies.put("GET /auth/realms/sunquizzed", new Reply(200, "<!doctype html>"));
		assertThat(answered()).contains("is not the realm of Keycloak", "status 200");
	}

	@Test
	void theClientIsRefused() {
		refuses(401, "invalid_client", BAD_CLIENT);
		assertThat(answered()).contains("no client sunquizzed, or it is disabled");
		refuses(401, "unauthorized_client", BAD_CLIENT);
		assertThat(answered()).contains("KEYCLOAK_CLIENT_SECRET is not the secret");
		refuses(400, "invalid_scope", "Invalid scopes: kc-admin-api");
		assertThat(answered()).contains("older than 26.8");
		refuses(401, "unauthorized_client", "Client not enabled to retrieve service account");
		assertThat(answered()).contains("no service account");
		refuses(403, "access_denied", "something\\nelse");
		assertThat(answered()).contains("access_denied something else (status 403)");
	}

	@Test
	void theClientLacksRights() {
		replies.put(ENDING, new Reply(403, "{}"));
		assertThat(answered()).contains("manage-users");
	}

	@Test
	void theLockIsOff() {
		replies.put("GET /auth/admin/realms/sunquizzed", new Reply(200, "{\"bruteForceProtected\":false}"));
		assertThat(answered()).contains("lock after wrong passwords is off");
	}
}
