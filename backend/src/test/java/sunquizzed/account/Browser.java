package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

/**
 * A browser as far as these tests need one: it keeps cookies by name and path, follows no
 * redirects, and sends only what a test asks for besides.
 */
class Browser {

	private static final HttpClient HTTP = HttpClient.newHttpClient();

	/** @param until when the browser drops it, or null for when it is closed */
	record Cookie(String value, String path, List<String> attributes, Instant until) {

		Cookie(String value, String path, List<String> attributes) {
			this(value, path, attributes, null);
		}
	}

	/** A login that has been started: the parameters that Keycloak was given. */
	record Started(String location, Map<String, String> parameters) {

		String state() {
			return parameters.get("state");
		}
	}

	record User(String subject, String username, String session) {

		static User of(String username) {
			return new User("subject-" + username, username, "session-" + username + "-" + UUID.randomUUID());
		}
	}

	private final int port;
	private final FakeKeycloak keycloak;
	private final Clock clock;
	final Map<String, Cookie> cookies = new ConcurrentHashMap<>();

	Browser(int port, FakeKeycloak keycloak, Clock clock) {
		this.port = port;
		this.keycloak = keycloak;
		this.clock = clock;
	}

	/** A second window of the same browser, but one that does not see the cookies yet set. */
	Browser copy() {
		var copy = new Browser(port, keycloak, clock);
		copy.cookies.putAll(cookies);
		return copy;
	}

	Browser copyWithout(String cookie) {
		var copy = copy();
		copy.cookies.remove(cookie);
		return copy;
	}

	/** A request with the cookies, and with these further headers, as name and value in turn. */
	HttpResponse<String> send(String method, String path, String body, String... headers) {
		var request = request(method, path, body == null ? HttpRequest.BodyPublishers.noBody()
				: HttpRequest.BodyPublishers.ofString(body), headers);
		if (body != null) {
			request.header("Content-Type", "application/json");
		}
		try {
			var response = HTTP.send(request.build(), HttpResponse.BodyHandlers.ofString());
			response.headers().allValues("set-cookie").forEach(this::keep);
			return response;
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
	}

	/** A change whose body is not JSON, which the caller sends off. */
	HttpRequest upload(String path, HttpRequest.BodyPublisher body) {
		if (cookie("XSRF-TOKEN") == null) {
			get("/api/account");
		}
		return request("POST", path, body, "X-XSRF-TOKEN", cookie("XSRF-TOKEN")).build();
	}

	private HttpRequest.Builder request(String method, String path, HttpRequest.BodyPublisher body,
			String... headers) {
		var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
				.timeout(Duration.ofSeconds(20))
				.method(method, body);
		cookies.values()
				.removeIf(cookie -> cookie.until() != null && !clock.instant().isBefore(cookie.until()));
		String sent = cookies.entrySet().stream()
				.filter(cookie -> URI.create("http://localhost" + path).getPath()
						.startsWith(cookie.getValue().path()))
				.map(cookie -> cookie.getKey() + "=" + cookie.getValue().value())
				.collect(Collectors.joining("; "));
		if (!sent.isEmpty()) {
			request.header("Cookie", sent);
		}
		for (int i = 0; i < headers.length; i += 2) {
			request.header(headers[i], headers[i + 1]);
		}
		return request;
	}

	private void keep(String header) {
		String[] parts = header.split("; *");
		String[] pair = parts[0].split("=", 2);
		var attributes = List.of(parts).subList(1, parts.length);
		if (attributes.contains("Max-Age=0") || pair[1].isEmpty()) {
			cookies.remove(pair[0]);
			return;
		}
		String path = attributes.stream()
				.filter(attribute -> attribute.startsWith("Path="))
				.map(attribute -> attribute.substring(5))
				.findFirst()
				.orElse("/");
		Instant until = attributes.stream()
				.filter(attribute -> attribute.startsWith("Max-Age="))
				.map(attribute -> clock.instant().plusSeconds(Long.parseLong(attribute.substring(8))))
				.findFirst()
				.orElse(null);
		cookies.put(pair[0], new Cookie(pair[1], path, attributes, until));
	}

	String cookie(String name) {
		Cookie cookie = cookies.get(name);
		return cookie == null ? null : cookie.value();
	}

	HttpResponse<String> get(String path) {
		return send("GET", path, null);
	}

	/** A change as the app's page makes it, with the proof that it is the app's page. */
	HttpResponse<String> change(String method, String path, String body) {
		if (cookie("XSRF-TOKEN") == null) {
			get("/api/account");
		}
		return send(method, path, body, "X-XSRF-TOKEN", cookie("XSRF-TOKEN"));
	}

	HttpResponse<String> logOut() {
		return change("POST", "/api/logout", null);
	}

	Started startLogin() {
		return startLogin("/api/login/keycloak");
	}

	Started startLogin(String path) {
		var response = get(path);
		assertThat(response.statusCode()).as(response.body()).isEqualTo(302);
		String location = response.headers().firstValue("location").orElseThrow();
		var parameters = new HashMap<String, String>();
		for (String pair : location.substring(location.indexOf('?') + 1).split("&")) {
			String[] parts = pair.split("=", 2);
			parameters.put(parts[0], URLDecoder.decode(parts[1], StandardCharsets.UTF_8));
		}
		return new Started(location, parameters);
	}

	/** Where Keycloak sends the browser after this user has given the right password. */
	String callback(Started login, User user) {
		String code = keycloak.grant(new FakeKeycloak.Granted(login.parameters().get("nonce"),
				login.parameters().get("code_challenge"), login.parameters().get("redirect_uri"), user.subject(),
				user.username(), user.session()));
		return "/api/logged-in?state=" + encode(login.state()) + "&session_state=" + user.session() + "&code=" + code;
	}

	static String encode(String value) {
		return java.net.URLEncoder.encode(value, StandardCharsets.UTF_8);
	}

	HttpResponse<String> returnWith(String callback) {
		return get(callback);
	}

	/** A whole login that succeeds. */
	User logIn(String username) {
		User user = User.of(username);
		var response = returnWith(callback(startLogin(), user));
		assertThat(response.headers().firstValue("location")).hasValue("/");
		return user;
	}
}
