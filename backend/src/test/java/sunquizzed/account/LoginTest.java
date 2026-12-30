package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Supplier;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;

import sunquizzed.account.Browser.User;
import tools.jackson.databind.json.JsonMapper;

/** Logging in and out, sessions and cookies (ADR 0009 and 0011). */
class LoginTest extends AccountTest {

	private static final String FAILED = "/?login=failed";

	private static String location(HttpResponse<String> response) {
		return response.headers().firstValue("location").orElse(null);
	}

	private static void assertLoggedIn(Browser browser, String username) {
		var response = browser.get("/api/account");
		assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
		assertThat(response.body()).isEqualTo("{\"username\":\"%s\"}".formatted(username));
	}

	private static void assertGuest(Browser browser) {
		var response = browser.get("/api/account");
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	private static void assertLapsed(Browser browser) {
		var response = browser.get("/api/account");
		assertThat(response.statusCode()).isEqualTo(200);
		assertThat(response.body()).isEqualTo("{\"lapsed\":true}");
	}

	private long accounts(String username) {
		return jdbc.sql("SELECT count(*) FROM account WHERE subject = ?")
				.param("subject-" + username)
				.query(Long.class)
				.single();
	}

	private static String unique(String name) {
		return name + "-" + UUID.randomUUID().toString().substring(0, 8);
	}

	@Test
	void theBrowserIsSentToKeycloakOnItsOwnAddressWithPkceStateAndNonce() {
		var login = browser().startLogin();

		assertThat(login.location()).startsWith("/auth/realms/sunquizzed/protocol/openid-connect/auth?");
		assertThat(login.parameters())
				.containsEntry("client_id", "sunquizzed")
				.containsEntry("response_type", "code")
				.containsEntry("redirect_uri", "http://localhost:" + port() + "/api/logged-in")
				.containsEntry("code_challenge_method", "S256")
				.containsKeys("state", "nonce", "code_challenge")
				.doesNotContainKey("client_secret");
		assertThat(login.parameters().get("scope").split(" ")).containsExactly("openid");
	}

	@Test
	void aGuestHasNoAccountAndGetsNoSession() {
		var browser = browser();

		assertGuest(browser);
		browser.startLogin();

		assertThat(browser.cookie("sunquizzed-session")).isNull();
		assertThat(browser.cookie("sunquizzed-login")).isNull();
	}

	@Test
	void theFirstLoginCreatesOneAccount() {
		String name = unique("anna");
		assertThat(accounts(name)).isZero();
		var browser = browser();

		browser.logIn(name);

		assertLoggedIn(browser, name);
		assertThat(accounts(name)).isOne();
		var created = jdbc.sql("SELECT created_at FROM account WHERE subject = ?")
				.param("subject-" + name)
				.query(java.time.OffsetDateTime.class)
				.single();
		assertThat(created.toInstant()).isEqualTo(clock.instant());

		pass(Duration.ofHours(1));
		browser().logIn(name);
		assertThat(accounts(name)).isOne();
		assertThat(jdbc.sql("SELECT created_at FROM account WHERE subject = ?")
				.param("subject-" + name)
				.query(java.time.OffsetDateTime.class)
				.single()).isEqualTo(created);
	}

	@Test
	void aRememberedNicknameIsTold() {
		String name = unique("asa");
		var browser = browser();
		browser.logIn(name);
		jdbc.sql("UPDATE account SET nickname = ? WHERE subject = ?").params("Åsa", "subject-" + name).update();

		assertThat(browser.get("/api/account").body())
				.isEqualTo("{\"username\":\"%s\",\"nickname\":\"Åsa\"}".formatted(name));
	}

	@Test
	void firstLoginsAtTheSameTimeShareOneAccount() throws Exception {
		String name = unique("crowd");
		var browsers = IntStream.range(0, 20).mapToObj(i -> browser()).toList();
		var callbacks = browsers.stream()
				.map(browser -> browser.callback(browser.startLogin(), User.of(name)))
				.toList();

		var responses = together(IntStream.range(0, 20)
				.<Supplier<HttpResponse<String>>>mapToObj(i -> () -> browsers.get(i).returnWith(callbacks.get(i)))
				.toList());

		assertThat(responses).allSatisfy(response -> assertThat(location(response)).isEqualTo("/"));
		browsers.forEach(browser -> assertLoggedIn(browser, name));
		assertThat(accounts(name)).isOne();
	}

	private static boolean asksForThePassword(Browser browser) {
		return "login".equals(browser.copy().startLogin().parameters().get("prompt"));
	}

	@Test
	void aLoginAsksForNoPasswordUntilSomeoneHasLoggedOut() {
		var browser = browser();
		assertThat(asksForThePassword(browser)).isFalse();
		browser.logIn(unique("ask"));
		assertThat(asksForThePassword(browser)).isFalse();
		pass(Duration.ofHours(12));
		assertThat(asksForThePassword(browser)).isFalse();

		browser.logOut();

		assertThat(asksForThePassword(browser)).isTrue();
		assertThat(browser.cookies.get("sunquizzed-ask").attributes())
				.contains("HttpOnly", "SameSite=Lax", "Path=/api/login");
		pass(Duration.ofDays(399));
		assertThat(asksForThePassword(browser)).isTrue();
		// A login that nobody finishes changes nothing.
		browser.startLogin();
		assertThat(asksForThePassword(browser)).isTrue();

		browser.logIn(unique("next"));

		assertThat(asksForThePassword(browser)).isFalse();
	}

	@Test
	void aLogoutThatFailsChangesNothingAboutTheNextLogin() {
		var browser = browser();
		browser.logIn(unique("stays"));
		keycloak.endStatus = 500;

		browser.logOut();

		assertThat(asksForThePassword(browser)).isFalse();
	}

	/** Keycloak takes the password on a page left open for any time, and sends a code back. */
	@ParameterizedTest
	@ValueSource(longs = { 5, 29 * 24, 31 * 24 })
	void afterALoginThatTookTooLongTheNextOneAsksForThePassword(long hours) {
		var browser = browser();
		User anna = browser.logIn(unique("anna"));
		User bob = User.of(unique("bob"));
		String callback = browser.callback(browser.startLogin(), bob);
		pass(Duration.ofHours(hours));

		assertThat(location(browser.returnWith(callback))).isEqualTo(FAILED);

		assertThat(asksForThePassword(browser)).isTrue();
		// While the cookie of that login lasts, "Log out" also ends the right session.
		if (hours < 30 * 24) {
			assertThat(browser.cookie("sunquizzed-login")).isEqualTo(bob.session()).isNotEqualTo(anna.session());
		}
	}

	@Test
	void anErrorFromKeycloakDoesNotMakeTheNextLoginAsk() {
		var browser = browser();
		var login = browser.startLogin();

		browser.returnWith("/api/logged-in?state=" + Browser.encode(login.state()) + "&error=access_denied");

		assertThat(asksForThePassword(browser)).isFalse();
	}

	@ParameterizedTest
	@ValueSource(strings = { "en", "sv" })
	void keycloakIsAskedForTheLanguageOfTheApp(String language) {
		var login = browser().startLogin("/api/login/keycloak?language=" + language);

		assertThat(login.parameters())
				.containsEntry("ui_locales", language)
				.containsKeys("state", "nonce", "code_challenge");
	}

	@ParameterizedTest
	@ValueSource(strings = { "", "?language=", "?language=de", "?language=SV", "?language=sv%20en",
			"?language=sv%26prompt%3Dnone", "?ui_locales=sv", "?prompt=none" })
	void nothingElseReachesKeycloak(String query) {
		var login = browser().startLogin("/api/login/keycloak" + query);

		assertThat(login.parameters()).doesNotContainKeys("ui_locales", "prompt", "language");
	}

	private static List<String> states(Browser browser) {
		return browser.cookies.keySet().stream().filter(cookie -> cookie.startsWith("sunquizzed-state-")).toList();
	}

	@Test
	void abandonedLoginsLeaveOnlyTheLatestTenCookies() {
		var browser = browser();
		var first = browser.startLogin();
		String firstCallback = browser.callback(first, User.of(unique("first")));
		var latest = first;
		for (int i = 0; i < 100; i++) {
			pass(Duration.ofMillis(1));
			latest = browser.startLogin();
			assertThat(states(browser)).hasSizeLessThanOrEqualTo(10);
		}
		assertThat(states(browser)).hasSize(10);
		assertThat(states(browser)).doesNotContain("sunquizzed-state-" + first.state().replace("=", ""));

		assertThat(location(browser.returnWith(browser.callback(latest, User.of(unique("latest")))))).isEqualTo("/");
		assertThat(location(browser.returnWith(firstCallback))).isEqualTo(FAILED);
	}

	@Test
	void theCookiesAreHttpOnlyAndLaxAndThereIsNoHsts() {
		var browser = browser();
		browser.logIn(unique("cookies"));

		assertThat(browser.cookies.get("sunquizzed-session").attributes())
				.contains("HttpOnly", "SameSite=Lax")
				.doesNotContain("Secure");
		assertThat(browser.cookies.get("sunquizzed-login").attributes())
				.contains("HttpOnly", "SameSite=Lax", "Path=/api", "Max-Age=2592000")
				.doesNotContain("Secure");
		// The page must be able to read this one.
		assertThat(browser.cookies.get("XSRF-TOKEN").attributes())
				.contains("SameSite=Lax", "Path=/")
				.doesNotContain("HttpOnly");
		assertThat(browser.get("/api/account").headers().firstValue("strict-transport-security")).isEmpty();
	}

	@Test
	void overHttpsTheCookiesAreSecure() {
		var browser = browser();
		// As the proxy says it, which the tests on this machine are trusted to do.
		var started = browser.send("GET", "/api/login/keycloak", null, "X-Forwarded-Proto", "https");
		String state = location(started).replaceAll(".*[?&]state=([^&]*).*", "$1");
		var parameters = browser.startLogin().parameters();
		assertThat(parameters.get("redirect_uri")).startsWith("http://");
		var secure = browser.send("GET", "/api/account", null, "X-Forwarded-Proto", "https");

		assertThat(started.headers().allValues("set-cookie")).isNotEmpty()
				.allSatisfy(cookie -> assertThat(cookie).contains("Secure"));
		assertThat(location(started)).contains("redirect_uri=https://");
		assertThat(secure.headers().firstValue("strict-transport-security")).isEmpty();
		assertThat(state).isNotBlank();
		var loggedIn = browser();
		User user = User.of(unique("tls"));
		var login = loggedIn.startLogin();
		var back = loggedIn.send("GET", loggedIn.callback(login, user), null);
		assertThat(back.headers().allValues("set-cookie")).noneMatch(cookie -> cookie.contains("Secure"));
	}

	@ParameterizedTest
	@ValueSource(strings = { "/quizzes", "/play/482913", "/quizzes/0d7835a3-52f2?x=1&y=%C3%A5#top" })
	void aPathInTheAppIsReturnedTo(String path) {
		var browser = browser();
		var login = browser.startLogin("/api/login/keycloak?returnTo=" + Browser.encode(path));

		var response = browser.returnWith(browser.callback(login, User.of(unique("back"))));

		assertThat(location(response)).isEqualTo(path);
	}

	@ParameterizedTest
	@ValueSource(strings = { "returnTo=https%3A%2F%2Fevil.example", "returnTo=%2F%2Fevil.example",
			"returnTo=evil.example", "returnTo=javascript%3Aalert(1)", "returnTo=%2F%5Cevil.example",
			"returnTo=%5C%5Cevil.example", "returnTo=%2Fa%5Cb", "returnTo=%2F%09%2Fevil.example",
			"returnTo=%2F%0D%0ASet-Cookie%3Ax%3Dy", "returnTo=%2F%00", "returnTo=%2F%7F", "returnTo=%2F%C2%85",
			"returnTo=%2F%E2%80%A8", "returnTo=%2F%E2%80%A9", "returnTo=%20%2Fquizzes", "returnTo=%2Fa%20b",
			"returnTo=%2F%C3%A5", "returnTo=", "returnTo", "other=%2Fquizzes",
			"returnTo=%2F%2Fevil.example&returnTo=%2Fquizzes" })
	void anythingElseReturnsToTheStartPage(String query) {
		var browser = browser();
		var login = browser.startLogin("/api/login/keycloak?" + query);

		var response = browser.returnWith(browser.callback(login, User.of(unique("back"))));

		assertThat(location(response)).isEqualTo("/");
		assertThat(response.headers().allValues("set-cookie")).noneMatch(cookie -> cookie.startsWith("x="));
	}

	@Test
	void theLoginEndsTwelveHoursAfterTheLatestOne() {
		String name = unique("limit");
		var browser = browser();
		browser.logIn(name);

		pass(Duration.ofHours(11));
		assertLoggedIn(browser, name);
		String first = browser.cookie("sunquizzed-session");
		// Again in the same session.
		browser.logIn(name);
		assertThat(browser.cookie("sunquizzed-session")).isEqualTo(first);

		pass(Duration.ofHours(11));
		assertLoggedIn(browser, name);
		pass(Duration.ofHours(1).minusMillis(1));
		assertLoggedIn(browser, name);
		pass(Duration.ofMillis(1));
		assertLapsed(browser);
		// And stays so.
		assertLapsed(browser);
	}

	/** So that an id planted in a browser is never that of a logged-in session. */
	@Test
	void anotherUserGetsAnotherSessionId() {
		var browser = browser();
		browser.logIn(unique("anna"));
		var planted = browser.copy();
		String first = browser.cookie("sunquizzed-session");
		String bob = unique("bob");

		browser.logIn(bob);

		assertThat(browser.cookie("sunquizzed-session")).isNotEqualTo(first);
		assertLoggedIn(browser, bob);
		assertGuest(planted.copyWithout("sunquizzed-login"));
	}

	/** So that a token that was read or planted before a login is of no use after it. */
	@Test
	void aLoginRenewsTheTokenThatProvesAPageOfTheApp() {
		var browser = browser();
		browser.get("/api/account");
		String before = browser.cookie("XSRF-TOKEN");

		browser.logIn(unique("token"));

		assertThat(browser.cookie("XSRF-TOKEN")).isNotBlank().isNotEqualTo(before);
	}

	@Test
	void aSessionIdThatTheAppDidNotMakeIsNotTakenOver() {
		var browser = browser();
		browser.cookies.put("sunquizzed-session", new Browser.Cookie("PLANTED", "/", List.of()));

		browser.logIn(unique("fixation"));

		assertThat(browser.cookie("sunquizzed-session")).isNotEqualTo("PLANTED");
	}

	@Test
	void manyRequestsAsTheLoginEndsAreAllAnswered() throws Exception {
		var browser = browser();
		browser.logIn(unique("rush"));
		pass(Duration.ofHours(12));
		var windows = IntStream.range(0, 30).mapToObj(i -> browser.copy()).toList();

		var responses = together(windows.stream()
				.<Supplier<HttpResponse<String>>>map(window -> () -> window.get("/api/account"))
				.toList());

		assertThat(responses).allSatisfy(response -> {
			assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
			assertThat(response.body()).isEqualTo("{\"lapsed\":true}");
		});
	}

	@Test
	void anUnusableLoginCookieIsNoLogin() {
		var browser = browser();
		browser.cookies.put("sunquizzed-login", new Browser.Cookie("../users/x", "/api", List.of()));

		assertGuest(browser);
		assertThat(browser.logOut().statusCode()).isEqualTo(204);
		assertThat(keycloak.ended).isEmpty();
	}

	@Test
	void loggingOutEndsTheSessionHereAndInKeycloak() {
		var browser = browser();
		User user = browser.logIn(unique("out"));
		var other = browser.copy();

		var response = browser.logOut();

		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
		assertThat(keycloak.ended).containsExactly(user.session());
		assertThat(browser.cookie("sunquizzed-login")).isNull();
		assertGuest(browser);
		// Also the session itself, not only the cookie in this window.
		other.cookies.remove("sunquizzed-login");
		assertGuest(other);
	}

	/** The page has requests of its own under way when "Log out" is pressed. */
	@ParameterizedTest
	@ValueSource(strings = { "/api/account", "/api/quizzes" })
	void aRequestUnderWayDuringALogoutDoesNotBringTheLoginBack(String path) throws Exception {
		var browser = browser();
		browser.logIn(unique("under-way"));
		assertThat(browser.get("/api/account").statusCode()).isEqualTo(200);
		String session = browser.cookie("sunquizzed-session");
		var read = new CountDownLatch(1);
		var loggedOut = new CountDownLatch(1);
		// The first that a request asks the time for is whether the login it has read is too old.
		clock.atNextRequest(() -> {
			read.countDown();
			await(loggedOut);
		});

		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var underWay = threads.submit(() -> browser.get(path));
			try {
				await(read);
				assertThat(browser.logOut().statusCode()).isEqualTo(204);
			}
			finally {
				loggedOut.countDown();
			}
			// It was sent with the login, and is answered as such.
			assertThat(underWay.get().statusCode()).isEqualTo(200);
			assertThat(underWay.get().headers().allValues("set-cookie"))
					.noneMatch(cookie -> cookie.startsWith("sunquizzed-session="));
		}

		assertThat(browser.cookie("sunquizzed-session")).isEqualTo(session);
		assertGuest(browser);
	}

	@Test
	void loggingOutWorksWithoutASession() {
		var browser = browser();
		User user = browser.logIn(unique("lapsed"));
		pass(Duration.ofHours(12));
		assertLapsed(browser);

		assertThat(browser.logOut().statusCode()).isEqualTo(204);

		assertThat(keycloak.ended).containsExactly(user.session());
		assertGuest(browser);
	}

	@Test
	void loggingOutAsAGuestAsksNothingOfKeycloak() {
		keycloak.stall();

		assertThat(browser().logOut().statusCode()).isEqualTo(204);
	}

	@Test
	void loggingOutEndsTheSessionsOfTheLoginAndOfTheCookie() {
		var browser = browser();
		User user = browser.logIn(unique("both"));
		browser.cookies.put("sunquizzed-login", new Browser.Cookie("another-session", "/api", List.of()));

		assertThat(browser.logOut().statusCode()).isEqualTo(204);

		assertThat(keycloak.ended).containsExactlyInAnyOrder(user.session(), "another-session");
	}

	@Test
	void aSessionThatKeycloakNoLongerHasCountsAsEnded() {
		var browser = browser();
		browser.logIn(unique("gone"));
		keycloak.endStatus = 404;

		assertThat(browser.logOut().statusCode()).isEqualTo(204);

		assertGuest(browser);
	}

	@ParameterizedTest
	@ValueSource(ints = { 401, 403, 500, 503 })
	void ifKeycloakCannotEndTheSessionNobodyIsLoggedOut(int status) {
		String name = unique("kept");
		var browser = browser();
		User user = browser.logIn(name);
		keycloak.endStatus = status;

		var response = browser.logOut();

		assertProblem(response, 503, "Service Unavailable", "login_unavailable");
		assertThat(browser.cookie("sunquizzed-login")).isEqualTo(user.session());
		assertLoggedIn(browser, name);
		keycloak.endStatus = 204;
		assertThat(browser.logOut().statusCode()).isEqualTo(204);
	}

	@Test
	void aSilentKeycloakGivesLoginUnavailableWithinFiveSeconds() {
		String name = unique("silent");
		var browser = browser();
		browser.logIn(name);
		browser.get("/api/account");
		keycloak.stall();
		Instant started = Instant.now();

		var response = browser.logOut();

		assertThat(Duration.between(started, Instant.now())).isLessThan(Duration.ofSeconds(5));
		assertProblem(response, 503, "Service Unavailable", "login_unavailable");
		assertLoggedIn(browser, name);
	}

	@Test
	void aSilentKeycloakDoesNotHoldALoginForEver() {
		var browser = browser();
		String callback = browser.callback(browser.startLogin(), User.of(unique("slow")));
		keycloak.stall();

		var response = browser.returnWith(callback);

		assertThat(location(response)).isEqualTo(FAILED);
		assertThat(browser.cookie("sunquizzed-session")).isNull();
	}

	@Test
	void onlyTheHeaderProvesThatAPageOfTheAppAsks() {
		String name = unique("csrf");
		var browser = browser();
		browser.logIn(name);
		browser.get("/api/account");
		String token = browser.cookie("XSRF-TOKEN");

		for (var response : List.of(
				browser.send("POST", "/api/logout", null),
				browser.send("POST", "/api/logout?_csrf=" + token, null),
				browser.send("POST", "/api/logout", "_csrf=" + token, "Content-Type",
						"application/x-www-form-urlencoded"),
				browser.send("POST", "/api/logout", null, "X-XSRF-TOKEN", "another"),
				// A game token is never sent by a browser on its own, but logging out always asks.
				browser.send("POST", "/api/logout", null, "Game-Token", "x"),
				// The path as the application reads it.
				browser.send("POST", "/api/%6Cogout", null),
				browser.send("POST", "/api/quizzes", "{\"title\":\"x\"}"),
				browser.send("POST", "/api/quizzes?_csrf=" + token, "{\"title\":\"x\"}"),
				browser.send("POST", "/api/games/000000/players", "{}"))) {
			assertProblem(response, 403, "Forbidden", "csrf_failed");
		}
		assertThat(keycloak.ended).isEmpty();
		assertLoggedIn(browser, name);
		assertThat(browser.send("POST", "/api/quizzes", "{\"title\":\"x\"}", "X-XSRF-TOKEN", token).statusCode())
				.isEqualTo(201);
	}

	@Test
	void aRequestWithAGameTokenNeedsNoOtherProof() {
		var browser = browser();
		browser.logIn(unique("token"));

		var response = browser.send("POST", "/api/games/000000/finish", null, "Game-Token", "x");

		assertProblem(response, 404, "Not Found", "game_not_found");
	}

	@Test
	void aGuestNeedsNoProofExceptToLogOut() {
		var browser = browser();
		String join = "{\"joinId\":\"%s\",\"nickname\":\"Bo\"}".formatted(java.util.UUID.randomUUID());

		assertProblem(browser.send("POST", "/api/games/000000/players", join), 404, "Not Found", "game_not_found");
		assertProblem(browser.send("POST", "/api/logout", null), 403, "Forbidden", "csrf_failed");
		pass(Duration.ofSeconds(1));
		browser.logIn(unique("was"));
		pass(Duration.ofHours(12));
		// An ended login is no login: it needs no proof, and nothing that needs one is done with it.
		assertProblem(browser.send("POST", "/api/games/000000/players", join), 404, "Not Found", "game_not_found");
		assertProblem(browser.send("POST", "/api/quizzes", "{\"title\":\"x\"}"), 401, "Unauthorized",
				"login_required");
		assertProblem(browser.send("POST", "/api/logout", null), 403, "Forbidden", "csrf_failed");
	}

	@Test
	void twoTabsThatLogInAtOnceBothEndUpLoggedIn() {
		String name = unique("tabs");
		var browser = browser();
		var first = browser.startLogin();
		var second = browser.startLogin();
		User user = User.of(name);

		var firstBack = browser.returnWith(browser.callback(first, user));
		var secondBack = browser.returnWith(browser.callback(second, user));

		assertThat(location(firstBack)).isEqualTo("/");
		assertThat(location(secondBack)).isEqualTo("/");
		assertLoggedIn(browser, name);
		assertThat(browser.cookies.keySet()).noneMatch(cookie -> cookie.startsWith("sunquizzed-state-"));
	}

	@Test
	void twoTabsThatStartAndReturnAtTheSameTimeBothSucceed() throws Exception {
		String name = unique("race");
		for (boolean alreadyLoggedIn : new boolean[] { false, true }) {
			var browser = browser();
			if (alreadyLoggedIn) {
				browser.logIn(name);
			}
			// Both start before either has a cookie of the other.
			var one = browser.copy();
			var two = browser.copy();
			var firstStarted = one.startLogin("/api/login/keycloak?returnTo=/one");
			var secondStarted = two.startLogin("/api/login/keycloak?returnTo=/two");
			browser.cookies.putAll(one.cookies);
			browser.cookies.putAll(two.cookies);
			User user = User.of(name);
			var left = browser.copy();
			var right = browser.copy();
			String first = left.callback(firstStarted, user);
			String second = right.callback(secondStarted, user);

			var responses = together(List.<Supplier<HttpResponse<String>>>of(() -> left.returnWith(first),
					() -> right.returnWith(second)));

			assertThat(responses.stream().map(LoginTest::location)).containsExactly("/one", "/two");
			assertLoggedIn(left, name);
			assertLoggedIn(right, name);
		}
	}

	@Test
	void aReturnIsAcceptedOnce() {
		var browser = browser();
		var login = browser.startLogin();
		var replayer = browser.copy();
		var stranger = browser();
		var later = browser.copy();
		String callback = browser.callback(login, User.of(unique("once")));
		browser.returnWith(callback);

		// The same browser, at once: no failure to tell of, but no second login either.
		assertThat(location(replayer.returnWith(callback))).isEqualTo("/");
		assertThat(replayer.cookies).doesNotContainKey("sunquizzed-session");
		assertThat(location(stranger.returnWith(callback))).isEqualTo(FAILED);
		assertThat(stranger.cookies).doesNotContainKey("sunquizzed-session");
		pass(Duration.ofMinutes(1));
		assertThat(location(later.returnWith(callback))).isEqualTo(FAILED);
		assertThat(later.cookies).doesNotContainKey("sunquizzed-session");
	}

	/** Keycloak does this to two tabs that are opened at the same moment. */
	@Test
	void theSameReturnAgainInALoggedInBrowserIsNoFailure() {
		String name = unique("again");
		var browser = browser();
		var login = browser.startLogin();
		String callback = browser.callback(login, User.of(name));
		browser.returnWith(callback);

		assertThat(location(browser.returnWith(callback))).isEqualTo("/");
		assertLoggedIn(browser, name);
		// Another session of Keycloak is not this login.
		assertThat(location(browser.returnWith(callback.replace("session_state=", "session_state=x"))))
				.isEqualTo(FAILED);
		assertLoggedIn(browser, name);
	}

	/** Both with the state cookie, as when the two returns are under way at once. */
	@Test
	void aSecondReturnThatStillHasTheStateCookieDoesNotEndTheLogin() {
		String name = unique("double");
		var browser = browser();
		browser.logIn(name);
		var login = browser.startLogin();
		var cookies = browser.copy().cookies;
		User user = User.of(name);
		String callback = browser.callback(login, user);
		browser.returnWith(callback);
		var second = browser.copy();
		cookies.forEach((cookie, value) -> {
			if (cookie.startsWith("sunquizzed-state-")) {
				second.cookies.put(cookie, value);
			}
		});

		assertThat(location(second.returnWith(callback))).isEqualTo("/");
		assertLoggedIn(browser, name);
	}

	/** Back, after registering: the used page of Keycloak says that it has expired, with no code. */
	@Test
	void anExpiredPageOfKeycloakInALoggedInBrowserIsNoFailure() {
		String name = unique("back");
		var browser = browser();
		var login = browser.startLogin();
		String callback = browser.callback(login, User.of(name));
		browser.returnWith(callback);
		String expired = callback.substring(0, callback.indexOf('?'))
				+ "?error=temporarily_unavailable&error_description=authentication_expired&state=used";

		assertThat(location(browser.returnWith(expired))).isEqualTo("/");
		assertLoggedIn(browser, name);
		assertThat(location(browser().returnWith(expired))).isEqualTo(FAILED);
	}

	/** What Keycloak tells the later of two tabs that send the password at the same moment. */
	private static String expired(Browser.Started login) {
		return "/api/logged-in?error=temporarily_unavailable&error_description=authentication_expired&state="
				+ Browser.encode(login.state());
	}

	/** A return that is held while its code is exchanged, until {@link Held#release}. */
	private final class Held implements AutoCloseable {

		private final CountDownLatch arrived = new CountDownLatch(1);
		private final CountDownLatch released = new CountDownLatch(1);
		private final ExecutorService threads = Executors.newVirtualThreadPerTaskExecutor();

		Future<HttpResponse<String>> start(Browser browser, String callback) {
			holdTheNext();
			var response = threads.submit(() -> browser.returnWith(callback));
			await(arrived);
			return response;
		}

		private void holdTheNext() {
			keycloak.whileExchanging = () -> {
				keycloak.whileExchanging = () -> {
				};
				arrived.countDown();
				await(released);
			};
		}

		/** The answer to this return, which must not come before the held one is released. */
		Future<HttpResponse<String>> mustWait(Browser browser, String callback) {
			var response = threads.submit(() -> browser.returnWith(callback));
			assertThatThrownBy(() -> response.get(500, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
			return response;
		}

		void release() {
			released.countDown();
		}

		@Override
		public void close() {
			release();
			threads.close();
		}
	}

	private static void await(CountDownLatch latch) {
		try {
			assertThat(latch.await(10, TimeUnit.SECONDS)).isTrue();
		}
		catch (InterruptedException interrupted) {
			throw new IllegalStateException(interrupted);
		}
	}

	@Test
	void theSameReturnOfAnotherTabWaitsForTheFirstOne() throws Exception {
		String name = unique("same");
		var browser = browser();
		var login = browser.startLogin();
		var other = browser.copy();
		String callback = browser.callback(login, User.of(name));
		try (var held = new Held()) {
			var first = held.start(browser, callback);
			var second = held.mustWait(other, callback);
			held.release();

			assertThat(location(first.get())).isEqualTo("/");
			assertThat(location(second.get())).isEqualTo("/");
		}
		assertLoggedIn(browser, name);
		// Nothing failed, so the next login asks for no password.
		assertThat(other.cookies).doesNotContainKeys("sunquizzed-ask", "sunquizzed-session");
		assertThat(browser.startLogin().parameters()).doesNotContainKey("prompt");
	}

	@Test
	void ifTheFirstReturnFailsSoDoesTheOneThatWaitsForIt() throws Exception {
		var browser = browser();
		var login = browser.startLogin();
		var other = browser.copy();
		String callback = browser.callback(login, User.of(unique("broken")));
		keycloak.claims = claims -> claims.claim("nonce", "another");
		try (var held = new Held()) {
			var first = held.start(browser, callback);
			var second = held.mustWait(other, callback);
			held.release();

			assertThat(location(first.get())).isEqualTo(FAILED);
			assertThat(location(second.get())).isEqualTo(FAILED);
		}
		assertLapsed(browser);
		assertThat(other.cookie("sunquizzed-ask")).isNotNull();
	}

	@Test
	void anExpiredPageWaitsForTheLoginOfTheOtherTab() throws Exception {
		String name = unique("expired");
		var browser = browser();
		var one = browser.startLogin();
		var two = browser.startLogin();
		var other = browser.copy();
		try (var held = new Held()) {
			var first = held.start(browser, browser.callback(one, User.of(name)));
			var second = held.mustWait(other, expired(two));
			held.release();

			assertThat(location(first.get())).isEqualTo("/");
			assertThat(location(second.get())).isEqualTo("/");
		}
		assertLoggedIn(browser, name);
		assertThat(other.cookies).doesNotContainKey("sunquizzed-ask");
	}

	@Test
	void anExpiredPageThatArrivesFirstWaitsForTheLoginOfTheOtherTab() throws Exception {
		String name = unique("early");
		var browser = browser();
		var one = browser.startLogin();
		var two = browser.startLogin();
		var other = browser.copy();
		String callback = browser.callback(one, User.of(name));
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var second = threads.submit(() -> other.returnWith(expired(two)));
			assertThatThrownBy(() -> second.get(500, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);

			assertThat(location(browser.returnWith(callback))).isEqualTo("/");
			assertThat(location(second.get())).isEqualTo("/");
		}
	}

	/** The other tab has its answer, but this request was sent before the browser had it. */
	@Test
	void anExpiredPageSentBeforeTheSessionCookieCameIsNoFailure() {
		var browser = browser();
		var one = browser.startLogin();
		var two = browser.startLogin();
		var other = browser.copy();
		browser.returnWith(browser.callback(one, User.of(unique("late"))));

		assertThat(location(other.returnWith(expired(two)))).isEqualTo("/");
		assertThat(other.cookies).doesNotContainKey("sunquizzed-ask");
	}

	@Test
	void anExpiredPageAfterTheOtherTabHasBeenAnsweredIsNoFailure() {
		String name = unique("after");
		var browser = browser();
		var one = browser.startLogin();
		var two = browser.startLogin();
		browser.returnWith(browser.callback(one, User.of(name)));

		assertThat(location(browser.returnWith(expired(two)))).isEqualTo("/");
		assertLoggedIn(browser, name);
	}

	@Test
	void anExpiredPageIsAFailureWithoutAnotherLoginThatWorked() {
		// Alone, beside a login that never comes back, and beside one of another browser.
		var alone = browser();
		assertThat(location(alone.returnWith(expired(alone.startLogin())))).isEqualTo(FAILED);

		var waiting = browser();
		waiting.startLogin();
		assertThat(location(waiting.returnWith(expired(waiting.startLogin())))).isEqualTo(FAILED);

		browser().logIn(unique("somebody"));
		var stranger = browser();
		assertThat(location(stranger.returnWith(expired(stranger.startLogin())))).isEqualTo(FAILED);
		assertGuest(stranger);
	}

	/** Logged in long ago, one tries another login, and that one fails: it must be said. */
	@Test
	void anExpiredLoginOfSomeoneLoggedInForLongIsAFailure() {
		var browser = browser();
		browser.logIn(unique("long"));
		pass(Duration.ofMinutes(1));

		assertThat(location(browser.returnWith(expired(browser.startLogin())))).isEqualTo(FAILED);
	}

	@Test
	void aReturnToAnotherBrowserLogsNobodyIn() {
		var starter = browser();
		var victim = browser();
		String callback = starter.callback(starter.startLogin(), User.of(unique("fixed")));

		var response = victim.returnWith(callback);

		assertThat(location(response)).isEqualTo(FAILED);
		assertGuest(victim);
		assertThat(victim.cookies).doesNotContainKeys("sunquizzed-session", "sunquizzed-login");
	}

	@Test
	void aLoginMayTakeFourHoursAndNoMore() {
		var browser = browser();
		var slow = browser.startLogin();
		pass(Duration.ofHours(4).minusMillis(1));
		assertThat(location(browser.returnWith(browser.callback(slow, User.of(unique("slow")))))).isEqualTo("/");

		var tooSlow = browser().startLogin();
		var late = browser();
		var started = late.startLogin();
		pass(Duration.ofHours(4));
		assertThat(location(late.returnWith(late.callback(started, User.of(unique("late")))))).isEqualTo(FAILED);
		assertThat(tooSlow).isNotNull();
	}

	@Test
	void aBadIdTokenLogsNobodyIn() throws Exception {
		var otherKey = new RSAKeyGenerator(2048).keyID("realm-key").generate();
		List<Runnable> faults = List.of(
				() -> keycloak.signer = otherKey,
				() -> keycloak.claims = claims -> claims.audience("another-client"),
				() -> keycloak.claims = claims -> claims.claim("nonce", "another"),
				() -> keycloak.claims = claims -> claims
						.issueTime(java.util.Date.from(clock.instant().minusSeconds(900)))
						.expirationTime(java.util.Date.from(clock.instant().minusSeconds(600))),
				() -> keycloak.claims = claims -> claims.claim("preferred_username", null),
				() -> keycloak.claims = claims -> claims.subject(null));
		for (Runnable fault : faults) {
			keycloak.reset();
			fault.run();
			var browser = browser();

			var response = browser.returnWith(browser.callback(browser.startLogin(), User.of(unique("bad"))));

			assertThat(location(response)).isEqualTo(FAILED);
			assertGuest(browser.copyWithout("sunquizzed-login"));
		}
	}

	@Test
	void anIdTokenOfAnyAddressIsAccepted() {
		keycloak.claims = claims -> claims.issuer("https://quiz.example.com/auth/realms/sunquizzed");

		browser().logIn(unique("issuer"));
	}

	@Test
	void aLoginWhoseAccountCannotBeWrittenEndsWithoutASession() {
		var browser = browser();
		User anna = browser.logIn(unique("anna"));
		String bob = unique("bob");
		User user = User.of(bob);
		String callback = browser.callback(browser.startLogin(), user);
		jdbc.sql("ALTER TABLE account ADD CONSTRAINT refuse_all CHECK (false) NOT VALID").update();
		var session = browser.copy();
		try {
			var response = browser.returnWith(callback);

			assertThat(location(response)).isEqualTo(FAILED);
		}
		finally {
			jdbc.sql("ALTER TABLE account DROP CONSTRAINT refuse_all").update();
		}
		assertThat(accounts(bob)).isZero();
		// Anna's session is over too: Keycloak now has Bob.
		assertGuest(session.copyWithout("sunquizzed-login"));
		assertThat(browser.cookie("sunquizzed-login")).isEqualTo(user.session()).isNotEqualTo(anna.session());
		assertLapsed(browser);
		assertThat(browser.logOut().statusCode()).isEqualTo(204);
		assertThat(keycloak.ended).containsExactly(user.session());
	}

	@Test
	void aFailedLoginReplacesTheCookieOfAnEarlierUser() {
		var browser = browser();
		User anna = browser.logIn(unique("anna"));
		pass(Duration.ofHours(12));
		assertLapsed(browser);
		assertThat(browser.cookie("sunquizzed-login")).isEqualTo(anna.session());
		User bob = User.of(unique("bob"));
		String callback = browser.callback(browser.startLogin(), bob);
		// The code cannot be exchanged, though Keycloak has logged Bob in.
		keycloak.claims = claims -> claims.claim("nonce", "another");

		var response = browser.returnWith(callback);

		assertThat(location(response)).isEqualTo(FAILED);
		assertThat(browser.cookie("sunquizzed-login")).isEqualTo(bob.session());
		assertThat(browser.logOut().statusCode()).isEqualTo(204);
		assertThat(keycloak.ended).containsExactly(bob.session());
	}

	/** As after a restart of the backend, or a login that took too long. */
	@Test
	void aReturnForAForgottenLoginStillReplacesTheCookie() {
		var browser = browser();
		browser.logIn(unique("anna"));
		User bob = User.of(unique("bob"));
		String callback = browser.callback(browser.startLogin(), bob);
		pass(Duration.ofDays(29));

		var response = browser.returnWith(callback);

		assertThat(location(response)).isEqualTo(FAILED);
		assertThat(browser.cookie("sunquizzed-login")).isEqualTo(bob.session());
	}

	@Test
	void aFailedReturnWithoutAUsableSessionRemovesTheCookie() {
		var browser = browser();
		browser.logIn(unique("anna"));
		var login = browser.startLogin();

		browser.returnWith("/api/logged-in?state=" + Browser.encode(login.state()) + "&code=unknown");

		assertThat(browser.cookie("sunquizzed-login")).isNull();
	}

	/** Keycloak says that nobody was logged in, so whoever was before still has that session. */
	@Test
	void anErrorFromKeycloakChangesNoCookieAndNoSession() {
		String name = unique("anna");
		var browser = browser();
		User anna = browser.logIn(name);
		var login = browser.startLogin();

		var response = browser
				.returnWith("/api/logged-in?state=" + Browser.encode(login.state()) + "&error=access_denied");

		assertThat(location(response)).isEqualTo(FAILED);
		assertThat(browser.cookie("sunquizzed-login")).isEqualTo(anna.session());
		assertLoggedIn(browser, name);
	}

	/** Another site can send a browser to the callback. That must not cost anyone their logout. */
	@ParameterizedTest
	@ValueSource(strings = { "/api/logged-in", "/api/logged-in?code=x&state=y&session_state=forged",
			"/api/logged-in?code=x&session_state=forged", "/api/logged-in?error=access_denied&state=y" })
	void aReturnThatThisBrowserDidNotStartChangesNothing(String path) {
		String name = unique("anna");
		var browser = browser();
		User anna = browser.logIn(name);

		var response = browser.returnWith(path);

		assertThat(location(response)).isEqualTo(FAILED);
		assertThat(browser.cookie("sunquizzed-login")).isEqualTo(anna.session());
		assertLoggedIn(browser, name);
	}

	@Test
	void anUnknownLoginIsNotFoundAndGuestsCanStillBeServed() {
		assertProblem(browser().get("/api/login/another"), 404, "Not Found", "not_found");
		assertProblem(browser().get("/api/login"), 404, "Not Found", "not_found");
		assertProblem(browser().get("/login"), 404, "Not Found", "not_found");
		assertProblem(browser().get("/oauth2/authorization/keycloak"), 404, "Not Found", "not_found");
		assertProblem(browser().change("POST", "/api/login/keycloak", null), 405, "Method Not Allowed",
				"method_not_allowed");
	}

	/** Sent by hand: the Java HTTP client refuses to build such a URI. */
	@ParameterizedTest
	@ValueSource(strings = { "/api/login/keycloak?returnTo=%zz", "/api/logged-in?state=%zz",
			"/api/logged-in?code=%zz&state=x" })
	void anUndecodableParameterIsNotAServerError(String path) throws Exception {
		for (String method : new String[] { "GET", "HEAD" }) {
			assertNoServerError(method, path);
		}
	}

	private void assertNoServerError(String method, String path) throws Exception {
		try (var socket = new java.net.Socket("localhost", port())) {
			socket.setSoTimeout(10_000);
			socket.getOutputStream()
					.write((method + " " + path + " HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
							.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
			String response = new String(socket.getInputStream().readAllBytes(),
					java.nio.charset.StandardCharsets.UTF_8);
			assertThat(response).doesNotStartWith("HTTP/1.1 5").startsWith("HTTP/1.1 ");
		}
	}

	@Test
	void whatARequestSaysCannotAddLinesToTheLog() {
		assertThat(SecurityConfiguration.forLog("a\r\nb\u2028c")).isEqualTo("a  b c");
		assertThat(SecurityConfiguration.forLog("x".repeat(600))).hasSize(500);
	}

	@Test
	void theAccountDocumentHasOnlyWhatIsSaid() {
		var browser = browser();
		browser.logIn(unique("json"));

		var account = JsonMapper.builder().build().readTree(browser.get("/api/account").body());

		assertThat(account.propertyNames()).containsExactly("username");
	}

	/** Runs them all at the same moment. */
	static <T> List<T> together(List<Supplier<T>> calls) throws Exception {
		var start = new CountDownLatch(1);
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var futures = calls.stream().map(call -> threads.submit(() -> {
				start.await();
				return call.get();
			})).toList();
			start.countDown();
			var results = new java.util.ArrayList<T>();
			for (Future<T> future : futures) {
				results.add(future.get());
			}
			return results;
		}
	}
}
