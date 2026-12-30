package sunquizzed.account;

import java.time.Duration;
import java.util.regex.Pattern;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * The cookie {@code sunquizzed-login}: the id of Keycloak's session, kept longer than our own, so
 * that logging out can still end it (ADR 0011). It proves nothing.
 */
final class LoginCookie {

	static final String NAME = "sunquizzed-login";

	private static final Duration AGE = Duration.ofDays(30);
	/** It goes into the path of a request to Keycloak, so nothing that could change the path. */
	private static final Pattern SESSION_ID = Pattern.compile("[A-Za-z0-9_-]{1,100}");

	private LoginCookie() {
	}

	/** The id in the cookie, or null without a usable one. */
	static String get(HttpServletRequest request) {
		String value = Cookies.get(request, NAME);
		return isSessionId(value) ? value : null;
	}

	/** Replaces the cookie; anything that is not a session id removes it. */
	static void set(HttpServletRequest request, HttpServletResponse response, String session) {
		boolean usable = isSessionId(session);
		Cookies.set(request, response, NAME, usable ? session : "", "/api", usable ? AGE : Duration.ZERO);
	}

	static boolean isSessionId(String value) {
		return value != null && SESSION_ID.matcher(value).matches();
	}
}
