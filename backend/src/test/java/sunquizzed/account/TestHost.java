package sunquizzed.account;

import java.time.Clock;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.test.context.DynamicPropertyRegistry;

/**
 * A logged-in user for the tests of other modules, who need one to write quizzes and open games.
 * They log in as the app does, through a Keycloak that the test controls.
 */
public final class TestHost {

	private static final FakeKeycloak keycloak = new FakeKeycloak();

	private final Browser browser;

	private TestHost(Browser browser) {
		this.browser = browser;
	}

	public static void settings(DynamicPropertyRegistry registry) {
		registry.add("KEYCLOAK_URL", keycloak::address);
		registry.add("KEYCLOAK_CLIENT_SECRET", () -> FakeKeycloak.SECRET);
	}

	/** @param clock the application's, by which its tokens must be valid */
	public static TestHost logIn(int port, Clock clock) {
		keycloak.now = clock.instant();
		var browser = new Browser(port, keycloak, clock);
		// A new one each time: an account may host only so many games at once.
		browser.logIn("host-" + UUID.randomUUID());
		// Brings the token that proves a change.
		browser.get("/api/account");
		return new TestHost(browser);
	}

	/** What the browser sends with a change, as names and values in turn. */
	public String[] headers() {
		String cookies = browser.cookies.entrySet()
				.stream()
				.map(cookie -> cookie.getKey() + "=" + cookie.getValue().value())
				.collect(Collectors.joining("; "));
		return new String[] { "Cookie", cookies, "X-XSRF-TOKEN", browser.cookie("XSRF-TOKEN") };
	}
}
