package sunquizzed.account;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import tools.jackson.databind.json.JsonMapper;

/**
 * What the backend calls of Keycloak: the token and key endpoints, and of the admin API what is
 * done with users and sessions. It checks the client secret and PKCE as Keycloak does. The real one
 * is tested in the browser tests.
 */
class FakeKeycloak {

	private static final String ADMIN = "/auth/admin/realms/sunquizzed/";

	static final String SECRET = "test \"secret\" \\ $&=+% a ${x} b ${HOME}";

	/** A login that the user has completed, waiting for the backend to fetch it with the code. */
	record Granted(String nonce, String challenge, String redirectUri, String subject, String username,
			String session) {
	}

	/** A user of the realm; one that logs in is added. */
	record Stored(String username, Instant created, String password, boolean locked) {
	}

	private final HttpServer server;
	private final RSAKey key;
	private final Map<String, Granted> codes = new ConcurrentHashMap<>();
	private volatile CountDownLatch stalled;

	/** The sessions that the backend has ended. */
	final List<String> ended = new CopyOnWriteArrayList<>();
	/** Changes the claims of the ID tokens, to make bad ones. */
	volatile Consumer<JWTClaimsSet.Builder> claims = builder -> {
	};
	/** Signs ID tokens with this key instead of the published one. */
	volatile RSAKey signer;
	/** By id. */
	final Map<String, Stored> users = new ConcurrentHashMap<>();
	/** The ids of the users that the backend has logged out everywhere. */
	final List<String> loggedOut = new CopyOnWriteArrayList<>();
	/** What the admin API answers to all, or 0 to do as asked. */
	volatile int adminStatus;
	/** The identity providers that a user is linked to, by the user's id. */
	final Map<String, Set<String>> links = new ConcurrentHashMap<>();
	/** How often the users have been listed. */
	final AtomicInteger listed = new AtomicInteger();
	/** The users that the backend has deleted. */
	final List<String> deleted = new CopyOnWriteArrayList<>();
	/** What deleting a user answers. */
	volatile int deleteStatus = 204;
	/** Runs while the backend waits for a user to be deleted. */
	volatile Runnable whileDeleting = () -> {
	};
	/** Runs while the backend waits for the tokens of a code. */
	volatile Runnable whileExchanging = () -> {
	};
	/** What ending a session answers. */
	volatile int endStatus = 204;
	volatile Instant now = Instant.parse("2026-12-27T10:00:00Z");

	FakeKeycloak() {
		try {
			key = new RSAKeyGenerator(2048).keyID("realm-key").generate();
			server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
		server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
		server.createContext("/", this::handle);
		server.start();
	}

	String address() {
		return "http://localhost:" + server.getAddress().getPort();
	}

	/** The code that Keycloak would send the browser back with. */
	String grant(Granted login) {
		String code = UUID.randomUUID().toString();
		codes.put(code, login);
		return code;
	}

	/** From now on nothing is answered, until {@link #reset()}. */
	void stall() {
		stalled = new CountDownLatch(1);
	}

	void reset() {
		CountDownLatch waiting = stalled;
		stalled = null;
		if (waiting != null) {
			waiting.countDown();
		}
		claims = builder -> {
		};
		signer = null;
		endStatus = 204;
		deleteStatus = 204;
		whileExchanging = () -> {
		};
		whileDeleting = () -> {
		};
		deleted.clear();
		ended.clear();
		users.clear();
		links.clear();
		loggedOut.clear();
		listed.set(0);
		adminStatus = 0;
		codes.clear();
	}

	private void handle(HttpExchange exchange) throws IOException {
		try (exchange) {
			CountDownLatch waiting = stalled;
			if (waiting != null) {
				try {
					waiting.await(30, TimeUnit.SECONDS);
				}
				catch (InterruptedException interrupted) {
					return;
				}
			}
			String path = exchange.getRequestURI().getPath();
			String realm = "/auth/realms/sunquizzed/protocol/openid-connect/";
			if (path.equals(realm + "certs")) {
				answer(exchange, 200, new JWKSet(key.toPublicJWK()).toString());
			}
			else if (path.equals(realm + "token")) {
				token(exchange);
			}
			else if (path.equals("/auth/realms/sunquizzed")) {
				answer(exchange, 200, "{\"realm\":\"sunquizzed\"}");
			}
			else if ((path + "/").startsWith(ADMIN)) {
				if (!"Bearer admin-token".equals(exchange.getRequestHeaders().getFirst("Authorization"))) {
					answer(exchange, 401, "{}");
				}
				else if (adminStatus != 0) {
					answer(exchange, adminStatus, "{}");
				}
				else if (path.length() < ADMIN.length()) {
					answer(exchange, 200, "{\"realm\":\"sunquizzed\",\"bruteForceProtected\":true}");
				}
				else if (path.endsWith("/sessions/" + KeycloakDiagnosis.NO_SESSION)) {
					// The check at start: there is no such session.
					answer(exchange, 404, "{}");
				}
				else {
					admin(exchange, path.substring(ADMIN.length()).split("/"));
				}
			}
			else {
				answer(exchange, 404, "{}");
			}
		}
	}

	/** The user that registers, or that was there before. */
	void register(String id, String username) {
		users.putIfAbsent(id, new Stored(username, Instant.parse("2026-12-30T05:17:04.512Z"), null, false));
	}

	private void admin(HttpExchange exchange, String[] path) throws IOException {
		String method = exchange.getRequestMethod();
		if (path[0].equals("sessions") && method.equals("DELETE")) {
			if (endStatus == 204) {
				ended.add(path[1]);
			}
			answer(exchange, endStatus, null);
		}
		else if (path[0].equals("users") && path.length == 1) {
			listed.incrementAndGet();
			var query = form(exchange.getRequestURI().getRawQuery());
			var page = users.keySet()
					.stream()
					.sorted()
					.skip(Long.parseLong(query.get("first")))
					.limit(Long.parseLong(query.get("max")))
					.map(this::json)
					.toList();
			answer(exchange, 200, "[" + String.join(",", page) + "]");
		}
		else if (path[0].equals("users") && path.length == 2 && method.equals("DELETE")) {
			whileDeleting.run();
			if (deleteStatus == 204) {
				deleted.add(path[1]);
				users.remove(path[1]);
			}
			answer(exchange, deleteStatus, null);
		}
		else if (path[0].equals("attack-detection") && users.containsKey(path[3])) {
			if (method.equals("DELETE")) {
				users.computeIfPresent(path[3],
						(id, user) -> new Stored(user.username(), user.created(), user.password(), false));
				answer(exchange, 204, null);
			}
			else {
				answer(exchange, 200, "{\"disabled\":%s}".formatted(users.get(path[3]).locked()));
			}
		}
		else if (path[0].equals("users") && users.containsKey(path[1])) {
			if (path.length == 2) {
				answer(exchange, 200, json(path[1]));
			}
			else if (path[2].equals("federated-identity")) {
				Set<String> linked = links.getOrDefault(path[1], Set.of());
				if (path.length == 4) {
					answer(exchange, linked.contains(path[3]) ? 204 : 404, null);
					links.remove(path[1]);
				}
				else {
					answer(exchange, 200, linked.stream()
							.map(provider -> "{\"identityProvider\":\"%s\"}".formatted(provider))
							.collect(Collectors.joining(",", "[", "]")));
				}
			}
			else if (path[2].equals("logout")) {
				loggedOut.add(path[1]);
				answer(exchange, 204, null);
			}
			else {
				var body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
				var value = JsonMapper.builder().build().readTree(body);
				if (!value.path("temporary").asBoolean() || !value.path("type").asString().equals("password")) {
					answer(exchange, 400, "{}");
					return;
				}
				users.computeIfPresent(path[1], (id, user) -> new Stored(user.username(), user.created(),
						value.path("value").asString(), user.locked()));
				answer(exchange, 204, null);
			}
		}
		else {
			answer(exchange, 404, "{}");
		}
	}

	private String json(String id) {
		Stored user = users.get(id);
		return "{\"id\":\"%s\",\"username\":\"%s\",\"createdTimestamp\":%d}".formatted(id, user.username(),
				user.created().toEpochMilli());
	}

	private void token(HttpExchange exchange) throws IOException {
		var form = form(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
		if (!"sunquizzed".equals(form.get("client_id")) || !SECRET.equals(form.get("client_secret"))) {
			answer(exchange, 401, "{\"error\":\"unauthorized_client\"}");
			return;
		}
		if ("client_credentials".equals(form.get("grant_type"))) {
			boolean scoped = "kc-admin-api".equals(form.get("scope"));
			answer(exchange, scoped ? 200 : 400, "{\"access_token\":\"admin-token\",\"token_type\":\"Bearer\"}");
			return;
		}
		whileExchanging.run();
		Granted login = codes.remove(form.getOrDefault("code", ""));
		if (login == null || !login.redirectUri().equals(form.get("redirect_uri"))
				|| !login.challenge().equals(hash(form.getOrDefault("code_verifier", "")))) {
			answer(exchange, 400, "{\"error\":\"invalid_grant\"}");
			return;
		}
		register(login.subject(), login.username());
		var builder = new JWTClaimsSet.Builder()
				.issuer("http://10.0.0.1:8090/auth/realms/sunquizzed")
				.subject(login.subject())
				.audience("sunquizzed")
				.issueTime(Date.from(now))
				.expirationTime(Date.from(now.plusSeconds(300)))
				.claim("nonce", login.nonce())
				.claim("preferred_username", login.username())
				.claim("sid", login.session());
		claims.accept(builder);
		try {
			RSAKey signing = signer == null ? key : signer;
			var token = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID("realm-key").build(),
					builder.build());
			token.sign(new RSASSASigner(signing));
			answer(exchange, 200, """
					{"access_token":"a","token_type":"Bearer","expires_in":300,"scope":"openid","id_token":"%s"}"""
					.formatted(token.serialize()));
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
	}

	private static Map<String, String> form(String body) {
		var values = new HashMap<String, String>();
		for (String pair : body.split("&")) {
			String[] parts = pair.split("=", 2);
			values.put(URLDecoder.decode(parts[0], StandardCharsets.UTF_8),
					URLDecoder.decode(parts.length > 1 ? parts[1] : "", StandardCharsets.UTF_8));
		}
		return values;
	}

	static String hash(String verifier) {
		try {
			return Base64.getUrlEncoder().withoutPadding().encodeToString(
					MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
	}

	private static void answer(HttpExchange exchange, int status, String body) {
		try {
			if (body == null || status == 204) {
				exchange.sendResponseHeaders(status, -1);
				return;
			}
			byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
			exchange.getResponseHeaders().set("Content-Type", "application/json");
			exchange.sendResponseHeaders(status, bytes.length);
			exchange.getResponseBody().write(bytes);
		}
		catch (IOException gone) {
			throw new UncheckedIOException(gone);
		}
	}
}
