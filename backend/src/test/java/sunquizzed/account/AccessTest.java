package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.test.context.TestPropertySource;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import sunquizzed.account.Browser.User;
import sunquizzed.game.LiveClient;
import sunquizzed.map.MapFiles;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Who may call what. */
@TestPropertySource(properties = "sunquizzed.reading-time=0s")
class AccessTest extends AdminTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();
	private static final String ID = "00000000-0000-0000-0000-000000000000";

	private enum Who {
		GUEST, LAPSED, LOGGED_IN, ADMINISTRATOR,
		/** A user whose account has the administrator's mark. */
		MARKED
	}

	private enum Needs {
		NOTHING, LOGIN, ADMIN
	}

	/** Every path under /api, with a request to it. */
	private static final Map<String, Needs> PATHS = new LinkedHashMap<>();
	static {
		PATHS.put("GET /api/info", Needs.NOTHING);
		PATHS.put("GET /api/map/{version}/{name}", Needs.NOTHING);
		PATHS.put("GET /api/map/{version}/regions/{country}", Needs.NOTHING);
		PATHS.put("GET /api/openapi", Needs.NOTHING);
		PATHS.put("GET /api/account", Needs.NOTHING);
		PATHS.put("GET /api/login/keycloak", Needs.NOTHING);
		PATHS.put("GET /api/logged-in", Needs.NOTHING);
		PATHS.put("GET /api/live", Needs.NOTHING);
		PATHS.put("POST /api/logout", Needs.NOTHING);
		PATHS.put("POST /api/games/{pin}/players", Needs.NOTHING);
		PATHS.put("POST /api/games/{pin}/answers", Needs.NOTHING);
		PATHS.put("PUT /api/games/{pin}/draft", Needs.NOTHING);
		PATHS.put("PUT /api/games/{pin}/lock", Needs.NOTHING);
		PATHS.put("POST /api/games/{pin}/advance", Needs.NOTHING);
		PATHS.put("POST /api/games/{pin}/rulings", Needs.NOTHING);
		PATHS.put("POST /api/games/{pin}/finish", Needs.NOTHING);
		PATHS.put("DELETE /api/games/{pin}/players/{playerId}", Needs.NOTHING);
		PATHS.put("POST /api/games", Needs.LOGIN);
		PATHS.put("GET /api/games", Needs.LOGIN);
		PATHS.put("GET /api/media", Needs.LOGIN);
		PATHS.put("POST /api/media", Needs.LOGIN);
		PATHS.put("DELETE /api/media/{file}", Needs.LOGIN);
		PATHS.put("GET /api/question-types", Needs.LOGIN);
		PATHS.put("POST /api/question-types", Needs.LOGIN);
		PATHS.put("PATCH /api/question-types/{id}", Needs.LOGIN);
		PATHS.put("DELETE /api/question-types/{id}", Needs.LOGIN);
		PATHS.put("GET /api/flags", Needs.LOGIN);
		PATHS.put("GET /api/ready-quizzes", Needs.LOGIN);
		PATHS.put("GET /api/ready-quizzes/{id}", Needs.LOGIN);
		PATHS.put("GET /api/practice", Needs.LOGIN);
		PATHS.put("GET /api/practice/question", Needs.LOGIN);
		PATHS.put("POST /api/practice/check", Needs.LOGIN);
		PATHS.put("POST /api/practice/results", Needs.LOGIN);
		PATHS.put("GET /api/practice/best", Needs.LOGIN);
		PATHS.put("POST /api/shares", Needs.LOGIN);
		PATHS.put("GET /api/shares", Needs.LOGIN);
		PATHS.put("PATCH /api/shares/{id}", Needs.LOGIN);
		PATHS.put("DELETE /api/shares/{id}", Needs.LOGIN);
		PATHS.put("DELETE /api/shares/{id}/runs/{number}", Needs.LOGIN);
		PATHS.put("GET /api/shares/{id}/board", Needs.NOTHING);
		PATHS.put("POST /api/shares/{id}/runs", Needs.NOTHING);
		PATHS.put("GET /api/shares/{id}/run", Needs.NOTHING);
		PATHS.put("PUT /api/shares/{id}/run/draft", Needs.NOTHING);
		PATHS.put("POST /api/shares/{id}/run/answers", Needs.NOTHING);
		PATHS.put("POST /api/shares/{id}/run/advance", Needs.NOTHING);
		PATHS.put("GET /api/results/played", Needs.LOGIN);
		PATHS.put("GET /api/results/played/{gameId}", Needs.LOGIN);
		PATHS.put("GET /api/results/hosted", Needs.LOGIN);
		PATHS.put("GET /api/results/hosted/{gameId}", Needs.LOGIN);
		PATHS.put("GET /api/quizzes", Needs.LOGIN);
		PATHS.put("POST /api/quizzes", Needs.LOGIN);
		PATHS.put("GET /api/quizzes/{quizId}", Needs.LOGIN);
		PATHS.put("PATCH /api/quizzes/{quizId}", Needs.LOGIN);
		PATHS.put("DELETE /api/quizzes/{quizId}", Needs.LOGIN);
		PATHS.put("POST /api/quizzes/{quizId}/questions", Needs.LOGIN);
		PATHS.put("PUT /api/quizzes/{quizId}/questions/{questionId}", Needs.LOGIN);
		PATHS.put("DELETE /api/quizzes/{quizId}/questions/{questionId}", Needs.LOGIN);
		PATHS.put("PUT /api/quizzes/{quizId}/question-order", Needs.LOGIN);
		PATHS.put("GET /api/registration", Needs.NOTHING);
		PATHS.put("POST /api/invite", Needs.NOTHING);
		PATHS.put("POST /api/invite-requests", Needs.NOTHING);
		PATHS.put("GET /api/invites", Needs.LOGIN);
		PATHS.put("POST /api/invites", Needs.LOGIN);
		PATHS.put("DELETE /api/invites/{id}", Needs.LOGIN);
		PATHS.put("POST /api/admin/login", Needs.NOTHING);
		PATHS.put("POST /api/admin/logout", Needs.NOTHING);
		PATHS.put("GET /api/admin/overview", Needs.ADMIN);
		PATHS.put("PUT /api/admin/registration", Needs.ADMIN);
		PATHS.put("GET /api/admin/invites", Needs.ADMIN);
		PATHS.put("POST /api/admin/invites", Needs.ADMIN);
		PATHS.put("POST /api/admin/invites/{id}/link", Needs.ADMIN);
		PATHS.put("POST /api/admin/invites/remove", Needs.ADMIN);
		PATHS.put("GET /api/admin/users", Needs.ADMIN);
		PATHS.put("GET /api/admin/users/{id}", Needs.ADMIN);
		PATHS.put("DELETE /api/admin/users/{id}", Needs.ADMIN);
		PATHS.put("POST /api/admin/users/{id}/password", Needs.ADMIN);
		PATHS.put("POST /api/admin/users/{id}/unlock", Needs.ADMIN);
		PATHS.put("PUT /api/admin/users/{id}/invites", Needs.ADMIN);
		PATHS.put("PUT /api/admin/users/{id}/administrator", Needs.ADMIN);
		PATHS.put("GET /api/admin/quizzes/{id}", Needs.ADMIN);
		PATHS.put("DELETE /api/admin/quizzes/{id}", Needs.ADMIN);
		PATHS.put("DELETE /api/admin/media/{file}", Needs.ADMIN);
		PATHS.put("GET /api/admin/question-types", Needs.ADMIN);
		PATHS.put("PATCH /api/admin/question-types/{id}", Needs.ADMIN);
		PATHS.put("DELETE /api/admin/question-types/{id}", Needs.ADMIN);
		// Last: it deletes the account that is logged in.
		PATHS.put("DELETE /api/account", Needs.LOGIN);
	}

	/** Paths that filters answer, which no controller names. */
	private static final java.util.Set<String> FILTERS = java.util.Set.of("GET /api/login/keycloak",
			"GET /api/logged-in", "GET /api/live");

	@Autowired
	@Qualifier("requestMappingHandlerMapping")
	private RequestMappingHandlerMapping mappings;

	@Autowired
	private MapFiles map;

	@Test
	void theListHereHasEveryEndpoint() {
		var endpoints = new TreeSet<>(FILTERS);
		mappings.getHandlerMethods().keySet().forEach(mapping -> {
			for (String path : mapping.getPatternValues()) {
				// The same document as YAML, which nothing uses: without a rule, so not found.
				// Nor has the link to Google one without Google: GoogleTest has it with.
				if (path.startsWith("/api") && !path.equals("/api/openapi.yaml") && !path.equals("/api/account/google")) {
					mapping.getMethodsCondition().getMethods().forEach(method -> endpoints.add(method + " " + path));
				}
			}
		});

		assertThat(PATHS.keySet()).containsExactlyInAnyOrderElementsOf(endpoints);
	}

	@Test
	void everyPathAsksForWhatItNeeds() {
		for (Who who : Who.values()) {
			PATHS.forEach((path, needs) -> {
				var browser = browser();
				if (who == Who.ADMINISTRATOR) {
					logInAsAdministrator(browser);
					everywhere(browser);
				}
				else if (who != Who.GUEST) {
					var user = browser.logIn("access-" + who);
					if (who == Who.MARKED) {
						mark(user);
					}
				}
				if (who == Who.LAPSED) {
					pass(Duration.ofHours(12));
				}
				var response = call(browser, path);

				String as = who + " " + path + ": " + response.statusCode() + " " + response.body();
				if (needs == Needs.LOGIN && who != Who.LOGGED_IN && who != Who.MARKED) {
					assertProblem(response, 401, "Unauthorized", "login_required");
				}
				else if (needs == Needs.ADMIN && who != Who.ADMINISTRATOR && who != Who.MARKED) {
					assertProblem(response, 401, "Unauthorized", "admin_login_required");
				}
				else if (!path.equals("POST /api/admin/login")) {
					// The paths of the administrator answer 404 for what the request names.
					assertThat(response.statusCode()).as(as).isNotEqualTo(401).isNotEqualTo(403)
							.isNotEqualTo(405).isLessThan(500);
					assertThat(response.body()).as(as).doesNotContain("\"code\":\"not_found\"");
				}
			});
		}
	}

	private void mark(User user) {
		done(administrator().change("PUT", "/api/admin/users/" + user.subject() + "/administrator",
				"{\"administrator\":true}"));
	}

	/** Both logins in one browser: each opens its own paths and no other. */
	@Test
	void aUserWhoIsAlsoTheAdministratorHasBoth() {
		var browser = browser();
		browser.logIn("both");
		logInAsAdministrator(browser);

		assertThat(browser.get("/api/quizzes").statusCode()).isEqualTo(200);
		assertThat(browser.get("/api/admin/overview").statusCode()).isEqualTo(200);
		assertThat(browser.change("POST", "/api/admin/logout", null).statusCode()).isEqualTo(204);
		assertThat(browser.get("/api/quizzes").statusCode()).isEqualTo(200);
		assertProblem(browser.get("/api/admin/overview"), 401, "Unauthorized", "admin_login_required");
	}

	private HttpResponse<String> call(Browser browser, String path) {
		String[] request = path.split(" ");
		String address = address(request[1]);
		return request[0].equals("GET") ? browser.get(address) : browser.change(request[0], address, "{}");
	}

	private String address(String pattern) {
		return pattern.replace("{pin}", "000000")
				.replace("{version}", map.version())
				.replace("{name}", "water.json")
				.replace("{country}", "SE.json")
				.replaceAll("\\{(quizId|questionId|playerId|gameId|file|id|number)}", ID);
	}

	/** Sends the administrator's cookie also where a browser would not, as someone could. */
	private static void everywhere(Browser browser) {
		var cookie = browser.cookies.get("sunquizzed-admin");
		browser.cookies.put("sunquizzed-admin", new Browser.Cookie(cookie.value(), "/", cookie.attributes()));
	}

	/** A browser sends the session cookie by itself, whatever the method. */
	@Test
	void everyChangeMadeWithASessionNeedsTheHeader() {
		var browser = browser();
		browser.logIn("header");
		logInAsAdministrator(browser);
		browser.get("/api/account");
		PATHS.keySet().stream().filter(path -> !path.startsWith("GET ")).forEach(path -> {
			String[] request = path.split(" ");

			var response = browser.send(request[0], address(request[1]), "{}");

			assertThat(response.statusCode()).as(path + " " + response.body()).isEqualTo(403);
			assertProblem(response, 403, "Forbidden", "csrf_failed");
		});
	}

	@Test
	void headIsGetWithoutTheBody() {
		assertThat(browser().send("HEAD", "/api/info", null).statusCode()).isEqualTo(200);
		assertThat(browser().send("HEAD", "/api/quizzes", null).statusCode()).isEqualTo(401);
	}

	@Test
	void aPathWithoutARuleIsNotFound() {
		var loggedIn = browser();
		loggedIn.logIn("unknown-paths");
		for (var browser : java.util.List.of(browser(), loggedIn)) {
			for (String path : new String[] { "/api", "/api/nothing", "/api/results", "/api/games/000000",
					"/api/openapi.yaml", "/api/account/x", "/api/live/x", "/api/admin", "/api/admin/nothing", "/actuator", "/actuator/env", "/error",
					"/" }) {
				assertProblem(browser.get(path), 404, "Not Found", "not_found");
				assertProblem(browser.change("POST", path, "{}"), 404, "Not Found", "not_found");
			}
		}
	}

	@Test
	void playersJoinAndPlayWithoutAnAccount() throws Exception {
		var host = browser();
		host.logIn("game-host");
		String quiz = json(host.change("POST", "/api/quizzes", "{\"title\":\"Q\"}"), 201).path("id").asString();
		json(host.change("POST", "/api/quizzes/" + quiz + "/questions?version=1", """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":1000,
				 "design":{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"?"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"A"},
				    {"id":"b","block":"text","text":"B"}]}]],
				  "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"many","right":["a"]}]}}""".formatted(UUID.randomUUID())), 201);
		var game = json(host.change("POST", "/api/games", "{\"quizId\":\"%s\"}".formatted(quiz)), 201);
		String pin = game.path("pin").asString();
		String hostToken = game.path("token").asString();

		var player = browser();
		String token = json(player.send("POST", "/api/games/" + pin + "/players",
				"{\"joinId\":\"%s\",\"nickname\":\"Bo\"}".formatted(UUID.randomUUID())), 201).path("token")
				.asString();
		// The token alone moves the game on, without any session.
		assertThat(browser().send("POST", "/api/games/" + pin + "/advance",
				"{\"state\":\"LOBBY\",\"questionNumber\":0}", "Game-Token", hostToken).statusCode()).isEqualTo(204);
		assertThat(player.send("POST", "/api/games/" + pin + "/answers",
				"{\"questionNumber\":1,\"answer\":{\"k1\":[\"a\"]}}", "Game-Token", token).statusCode())
				.isEqualTo(204);
		assertThat(player.cookies).doesNotContainKey("sunquizzed-session");
		try (var live = LiveClient.subscribed(port(), token)) {
			assertThat(live.state().path("role").asString()).isEqualTo("player");
		}
	}

	/** An ended login disturbs no game: the server closes no WebSocket of it. */
	@Test
	void theLiveConnectionOfALoggedInUserOutlivesTheLogin() throws Exception {
		var host = browser();
		host.logIn("live-host");
		String quiz = json(host.change("POST", "/api/quizzes", "{\"title\":\"Q\"}"), 201).path("id").asString();
		json(host.change("POST", "/api/quizzes/" + quiz + "/questions?version=1", """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,"maxPoints":1000,
				 "design":{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"?"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"A"},
				    {"id":"b","block":"text","text":"B"}]}]],
				  "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"many","right":["a"]}]}}""".formatted(UUID.randomUUID())), 201);
		var game = json(host.change("POST", "/api/games", "{\"quizId\":\"%s\"}".formatted(quiz)), 201);
		String pin = game.path("pin").asString();

		// The browser sends its cookies with the WebSocket, as it does with every request.
		String cookies = "sunquizzed-session=" + host.cookie("sunquizzed-session");
		try (var live = LiveClient.subscribed(port(), game.path("token").asString(), cookies)) {
			assertThat(live.state().path("role").asString()).isEqualTo("host");
			var other = host.copy();
			assertThat(other.logOut().statusCode()).isEqualTo(204);

			browser().send("POST", "/api/games/" + pin + "/players",
					"{\"joinId\":\"%s\",\"nickname\":\"Bo\"}".formatted(UUID.randomUUID()));

			assertThat(live.stateWhere(state -> state.path("playerCount").asInt() == 1)).isNotNull();
		}
	}

	private static JsonNode json(HttpResponse<String> response, int status) {
		assertThat(response.statusCode()).as(response.body()).isEqualTo(status);
		return JSON.readTree(response.body());
	}
}
