package sunquizzed.account;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.channels.UnresolvedAddressException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Optional;

import javax.net.ssl.SSLException;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Asks Keycloak what the app needs of it, and says what is wrong, as far as the answers tell. Nothing
 * is changed there.
 */
class KeycloakDiagnosis {

	/**
	 * @param silent whether Keycloak gave no answer of its own, as also while it is starting
	 * @param line what is wrong and what to do, without secrets
	 */
	record Fault(boolean silent, String line) {
	}

	/** Ends the diagnosis at its first fault. */
	private static final class Found extends Exception {

		private static final long serialVersionUID = 1L;

		private final transient Fault fault;

		Found(boolean silent, String line) {
			super(line, null, false, false);
			this.fault = new Fault(silent, line);
		}
	}

	private record Reply(int status, JsonNode body) {

		boolean isRealm(String name) {
			return status == 200 && body.path("realm").asString("").equals(name);
		}
	}

	/** A session that there is none of: ending it shows whether the client may, and ends nothing. */
	static final String NO_SESSION = "00000000-0000-0000-0000-000000000000";

	private final String address;
	private final String realm;
	/** The path of the realm and that of its admin API. */
	private final String path, admin;
	/** The address as the log shows it: without a user and password. */
	private final String shown;
	private final String secret;
	private final HttpClient http = HttpClient.newBuilder()
			.version(HttpClient.Version.HTTP_1_1)
			.connectTimeout(Duration.ofSeconds(3))
			.build();
	private final JsonMapper json = JsonMapper.builder().build();

	/** @param address {@code KEYCLOAK_URL}, without a slash at the end */
	KeycloakDiagnosis(String address, String realm, String secret) {
		this.address = address;
		this.realm = realm;
		this.path = "/auth/realms/" + realm;
		this.admin = "/auth/admin/realms/" + realm;
		this.shown = address.replaceFirst("//[^/]*@", "//");
		this.secret = secret;
	}

	/** Empty if all is as the app needs it. */
	Optional<Fault> diagnose() {
		try {
			checkSettings();
			checkRealm();
			checkClient(token());
			return Optional.empty();
		}
		catch (Found found) {
			return Optional.of(found.fault);
		}
	}

	private void checkSettings() throws Found {
		if (secret.isBlank()) {
			throw new Found(false, "KEYCLOAK_CLIENT_SECRET is not set: set it to the secret of the client sunquizzed");
		}
		if (address.endsWith("/auth")) {
			throw new Found(false, "KEYCLOAK_URL is " + shown + ": remove /auth at its end, which the app adds itself");
		}
	}

	private void checkRealm() throws Found {
		Reply found = get(path, null);
		if (found.status() == 404) {
			if (get("/auth/realms/master", null).isRealm("master")) {
				throw new Found(false, "Keycloak has no realm " + realm + ": import the app's realm file, as keycloak-files writes"
						+ " it, which Keycloak does at its start with --import-realm");
			}
			if (get("/realms/master", null).isRealm("master")) {
				throw new Found(false, "Keycloak at " + shown + " serves nothing under /auth: set"
						+ " KC_HTTP_RELATIVE_PATH=/auth on Keycloak");
			}
		}
		if (!found.isRealm(realm)) {
			throw new Found(false, "What answers at " + shown + " (status " + found.status() + ") is not the"
					+ " realm of Keycloak: check that KEYCLOAK_URL is Keycloak's address, and that Keycloak has"
					+ " KC_HTTP_RELATIVE_PATH=/auth");
		}
	}

	private String token() throws Found {
		String form = "grant_type=client_credentials&scope=kc-admin-api&client_id=" + Keycloak.CLIENT_ID
				+ "&client_secret=" + URLEncoder.encode(secret, StandardCharsets.UTF_8);
		Reply reply = send(request(path + "/protocol/openid-connect/token")
				.map(request -> request.header("Content-Type", "application/x-www-form-urlencoded")
						.POST(HttpRequest.BodyPublishers.ofString(form))));
		if (reply.status() == 200) {
			return reply.body().path("access_token").asString("");
		}
		String error = reply.body().path("error").asString("");
		String description = reply.body().path("error_description").asString("");
		if (error.equals("invalid_client")) {
			throw new Found(false, "The realm " + realm + " has no client sunquizzed, or it is disabled");
		}
		if (error.equals("invalid_scope")) {
			throw new Found(false, "Keycloak does not give the client sunquizzed the scope kc-admin-api: it is older"
					+ " than 26.8, or the client was not made from the app's realm file");
		}
		if (error.equals("unauthorized_client") && description.contains("service account")) {
			throw new Found(false, "The client sunquizzed has no service account: turn on \"Service accounts roles\""
					+ " for it in Keycloak");
		}
		if (error.equals("unauthorized_client") && description.contains("credentials")) {
			throw new Found(false, "KEYCLOAK_CLIENT_SECRET is not the secret of the client sunquizzed: make it the one"
					+ " under Clients, sunquizzed, Credentials in Keycloak");
		}
		throw new Found(false, "Keycloak refuses the client sunquizzed: " + plain(error + " " + description)
				+ " (status " + reply.status() + ")");
	}

	private void checkClient(String token) throws Found {
		Reply ending = send(request(admin + "/sessions/" + NO_SESSION)
				.map(request -> request.header("Authorization", "Bearer " + token).DELETE()));
		if (ending.status() == 403) {
			throw missingRights();
		}
		if (ending.status() != 404 && ending.status() != 204) {
			throw unexpected(ending);
		}
		Reply settings = get(admin, token);
		if (settings.status() == 403) {
			throw missingRights();
		}
		if (settings.status() != 200) {
			throw unexpected(settings);
		}
		if (!settings.body().path("bruteForceProtected").asBoolean(false)) {
			throw new Found(false, "The lock after wrong passwords is off: turn it on in the realm " + realm + ", under"
					+ " Realm settings, Security defenses, Brute force detection");
		}
	}

	private static Found missingRights() {
		return new Found(false, "The client sunquizzed may not manage users: give its service account the role"
				+ " manage-users of realm-management, and have that role in the client's scope");
	}

	private Found unexpected(Reply reply) {
		return new Found(false, "Keycloak at " + shown + " answers the app's client with status " + reply.status()
				+ ": see Keycloak's log");
	}

	private Reply get(String path, String token) throws Found {
		return send(request(path).map(request -> token == null ? request.GET()
				: request.header("Authorization", "Bearer " + token).GET()));
	}

	private Optional<HttpRequest.Builder> request(String path) {
		try {
			return Optional.of(HttpRequest.newBuilder(URI.create(address + path)).timeout(Duration.ofSeconds(5)));
		}
		catch (IllegalArgumentException invalid) {
			return Optional.empty();
		}
	}

	private Reply send(Optional<HttpRequest.Builder> request) throws Found {
		if (request.isEmpty()) {
			throw new Found(false, "KEYCLOAK_URL is '" + shown + "', which is not an address such as"
					+ " http://keycloak:8080 (a host name may not contain _)");
		}
		try {
			HttpResponse<String> response = http.send(request.get().build(), HttpResponse.BodyHandlers.ofString());
			if (response.statusCode() >= 500) {
				throw new Found(true, "Keycloak at " + shown + " answers with status " + response.statusCode()
						+ ": see Keycloak's log");
			}
			return new Reply(response.statusCode(), tree(response.body()));
		}
		catch (IOException failure) {
			throw new Found(true, "Keycloak cannot be reached at " + shown + ": " + reason(failure));
		}
		catch (InterruptedException stopping) {
			Thread.currentThread().interrupt();
			throw new Found(true, "Keycloak cannot be reached at " + shown + ": the app is stopping");
		}
	}

	/** An empty value for what is not JSON. */
	private JsonNode tree(String body) {
		try {
			return json.readTree(body);
		}
		catch (JacksonException notJson) {
			return json.createObjectNode();
		}
	}

	private static String reason(IOException failure) {
		for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
			if (cause instanceof UnresolvedAddressException || cause instanceof UnknownHostException) {
				return "there is no such host. Check KEYCLOAK_URL, that Keycloak is running and that the containers"
						+ " share a network";
			}
			if (cause instanceof SSLException) {
				return "the secure connection failed (" + plain(String.valueOf(cause.getMessage())) + ")";
			}
		}
		if (failure instanceof HttpTimeoutException) {
			return "no answer in time. Check KEYCLOAK_URL and that Keycloak is running";
		}
		return "the connection failed. Check KEYCLOAK_URL, its port and that Keycloak is running";
	}

	/** Text from outside as part of one line of the log. */
	private static String plain(String text) {
		String line = text.replaceAll("[\\p{Cntrl}\\s]+", " ").strip();
		return line.length() > 200 ? line.substring(0, 200) : line;
	}
}
