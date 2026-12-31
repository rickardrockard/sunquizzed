package sunquizzed.account;

import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Function;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.http.MediaType;
import org.springframework.http.client.ClientHttpRequestFactory;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import sunquizzed.Secrets;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import tools.jackson.databind.JsonNode;

/**
 * Keycloak as the backend reaches it, inside the network: the addresses that login needs, and its
 * admin API, with a service account that may only manage users (ADR 0009).
 */
@Component
class Keycloak {

	static final String CLIENT_ID = "sunquizzed";
	/** The user that Keycloak keeps for the client's own calls. */
	private static final String SERVICE_ACCOUNT = "service-account-" + CLIENT_ID;
	/** The realm, if {@code KEYCLOAK_REALM} names no other. */
	static final String DEFAULT_REALM = "sunquizzed";
	/** How many users are asked for at once. */
	static final int PAGE = 500;
	/** How long all the calls of one thing done through the admin API may take. */
	private static final Duration ADMIN_LIMIT = Duration.ofSeconds(4);

	private static final Logger log = LoggerFactory.getLogger(Keycloak.class);

	private final String address;
	private final String realm;
	private final String clientSecret;
	private final RestClient http = RestClient.builder().requestFactory(requestFactory()).build();
	private final ExecutorService calls = Executors.newVirtualThreadPerTaskExecutor();

	Keycloak(@Value("${sunquizzed.keycloak-url}") String address,
			@Value("${KEYCLOAK_REALM:}") String realm, ConfigurableEnvironment environment) {
		this.realm = realmName(realm);
		// Without a slash at the end: the paths begin with one.
		this.address = address.strip().replaceAll("/+$", "");
		this.clientSecret = Secrets.read(environment, "KEYCLOAK_CLIENT_SECRET");
	}

	String clientSecret() {
		return clientSecret;
	}

	/**
	 * The name of the realm: {@code sunquizzed} if none is set. Anything but a plain name fails the
	 * start, as it goes into addresses; and so does {@code master}, Keycloak's own.
	 */
	static String realmName(String set) {
		if (set.isEmpty()) {
			return DEFAULT_REALM;
		}
		if (!set.matches("[A-Za-z0-9][A-Za-z0-9_-]{0,62}") || set.equals("master")) {
			throw new IllegalStateException("KEYCLOAK_REALM is '" + set + "'. It must be the name of a realm of the"
					+ " app's own: letters, digits, - and _, and not master.");
		}
		return set;
	}

	String realm() {
		return realm;
	}

	/** The path of the realm, the same for the browser and for the backend. */
	String path() {
		return "/auth/realms/" + realm;
	}

	/** The admin API of the realm. */
	private String adminPath() {
		return "/auth/admin/realms/" + realm;
	}

	/** Where the backend reaches Keycloak. */
	String address() {
		return address;
	}

	/** An endpoint of the realm's OpenID Connect, such as {@code token}. */
	String endpoint(String name) {
		return address + path() + "/protocol/openid-connect/" + name;
	}

	/** Requests to Keycloak do not wait forever. */
	static ClientHttpRequestFactory requestFactory() {
		var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
				.version(HttpClient.Version.HTTP_1_1)
				.connectTimeout(Duration.ofSeconds(3))
				.build());
		factory.setReadTimeout(Duration.ofSeconds(5));
		return factory;
	}

	/**
	 * Ends these sessions of Keycloak; one that is already over counts as ended. If Keycloak does
	 * not do it in time, {@code login_unavailable}.
	 */
	void endSessions(Collection<String> sessions) {
		if (!sessions.isEmpty()) {
			delete("sessions", sessions);
		}
	}

	/**
	 * Deletes the user with this id, and with it its sessions; one that is already gone counts as
	 * deleted. If Keycloak does not do it in time, {@code login_unavailable}, and it is not known
	 * whether the user is still there.
	 */
	void deleteUser(String subject) {
		delete("users", List.of(subject));
	}

	/** A user of the realm. Service accounts are not users here. */
	record User(String id, String username, Instant created) {
	}

	/** Every user of the realm. This and the following give {@code login_unavailable} as above. */
	List<User> users() {
		return admin("list users", token -> {
			var users = new ArrayList<User>();
			for (int first = 0;; first += PAGE) {
				JsonNode page = http.get()
						.uri(address + adminPath() + "/users?briefRepresentation=true&first={first}&max={max}", first, PAGE)
						.headers(headers -> headers.setBearerAuth(token))
						.retrieve()
						.body(JsonNode.class);
				page.forEach(user -> {
					if (!isServiceAccount(user)) {
						users.add(user(user));
					}
				});
				if (page.size() < PAGE) {
					return users;
				}
			}
		});
	}

	/** Empty if there is no such user. */
	Optional<User> user(String id) {
		return admin("read a user", token -> {
			try {
				JsonNode user = http.get()
						.uri(address + adminPath() + "/users/{id}", id)
						.headers(headers -> headers.setBearerAuth(token))
						.retrieve()
						.body(JsonNode.class);
				return isServiceAccount(user) ? Optional.empty() : Optional.of(user(user));
			}
			catch (HttpClientErrorException.NotFound gone) {
				return Optional.empty();
			}
		});
	}

	/** Sets a password that the user must replace at the next login. */
	void setTemporaryPassword(String id, String password) {
		admin("set a password", token -> http.put()
				.uri(address + adminPath() + "/users/{id}/reset-password", id)
				.headers(headers -> headers.setBearerAuth(token))
				.contentType(MediaType.APPLICATION_JSON)
				.body(Map.of("type", "password", "value", password, "temporary", true))
				.retrieve()
				.toBodilessEntity());
	}

	/** Whether the user is linked to the identity provider. */
	boolean hasLink(String id, String provider) {
		return admin("read the links of a user", token -> http.get()
				.uri(address + adminPath() + "/users/{id}/federated-identity", id)
				.headers(headers -> headers.setBearerAuth(token))
				.retrieve()
				.body(JsonNode.class)
				.valueStream()
				.anyMatch(link -> link.path("identityProvider").asString("").equals(provider)));
	}

	/** Removes the user's link to the identity provider; none counts as removed. */
	void removeLink(String id, String provider) {
		admin("remove a link of a user", token -> {
			try {
				http.delete()
						.uri(address + adminPath() + "/users/{id}/federated-identity/{provider}", id, provider)
						.headers(headers -> headers.setBearerAuth(token))
						.retrieve()
						.toBodilessEntity();
			}
			catch (HttpClientErrorException.NotFound none) {
				log.debug("No link to remove", none);
			}
			return null;
		});
	}

	/** Ends every session of the user. */
	void logOut(String id) {
		admin("end the sessions of a user", token -> http.post()
				.uri(address + adminPath() + "/users/{id}/logout", id)
				.headers(headers -> headers.setBearerAuth(token))
				.retrieve()
				.toBodilessEntity());
	}

	/** Whether too many wrong passwords have locked the user out. */
	boolean isLocked(String id) {
		return admin("read a lock", token -> http.get()
				.uri(address + adminPath() + "/attack-detection/brute-force/users/{id}", id)
				.headers(headers -> headers.setBearerAuth(token))
				.retrieve()
				.body(JsonNode.class)
				.path("disabled")
				.asBoolean(false));
	}

	void unlock(String id) {
		admin("lift a lock", token -> http.delete()
				.uri(address + adminPath() + "/attack-detection/brute-force/users/{id}", id)
				.headers(headers -> headers.setBearerAuth(token))
				.retrieve()
				.toBodilessEntity());
	}

	private static boolean isServiceAccount(JsonNode user) {
		return user.hasNonNull("serviceAccountClientId")
				|| user.path("username").asString("").equals(SERVICE_ACCOUNT);
	}

	private static User user(JsonNode user) {
		return new User(user.path("id").asString(), user.path("username").asString(),
				Instant.ofEpochMilli(user.path("createdTimestamp").asLong()));
	}

	/** Deletes these of the realm's, through the admin API. */
	private void delete(String kind, Collection<String> ids) {
		admin("delete " + kind, token -> {
			for (String id : ids) {
				try {
					http.delete()
							.uri(address + adminPath() + "/{kind}/{id}", kind, id)
							.headers(headers -> headers.setBearerAuth(token))
							.retrieve()
							.toBodilessEntity();
				}
				catch (HttpClientErrorException.NotFound gone) {
					log.debug("Already gone in Keycloak: {}", kind, gone);
				}
			}
			return null;
		});
	}

	/** Calls the admin API, with a token of the service account, within a time limit for the whole. */
	private <T> T admin(String what, Function<String, T> calling) {
		// The limit also covers looking up the name of the server.
		Future<T> done = calls.submit(() -> calling.apply(token()));
		try {
			return done.get(ADMIN_LIMIT.toMillis(), TimeUnit.MILLISECONDS);
		}
		catch (TimeoutException | ExecutionException failure) {
			done.cancel(true);
			// One line: what is retried says this again and again while Keycloak is away.
			log.warn("Keycloak did not {}: {}", what, NestedExceptionUtils.getMostSpecificCause(failure).toString());
			log.debug("Keycloak did not {}", what, failure);
			throw new ApiException(ErrorCode.LOGIN_UNAVAILABLE);
		}
		catch (InterruptedException interrupted) {
			done.cancel(true);
			Thread.currentThread().interrupt();
			throw new ApiException(ErrorCode.LOGIN_UNAVAILABLE);
		}
	}

	private String token() {
		var form = new LinkedMultiValueMap<String, String>();
		form.add("grant_type", "client_credentials");
		form.add("scope", "kc-admin-api");
		form.add("client_id", CLIENT_ID);
		form.add("client_secret", clientSecret);
		return http.post()
				.uri(endpoint("token"))
				.contentType(MediaType.APPLICATION_FORM_URLENCODED)
				.body(form)
				.retrieve()
				.body(JsonNode.class)
				.path("access_token")
				.asString();
	}
}
