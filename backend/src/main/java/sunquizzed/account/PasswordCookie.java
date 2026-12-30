package sunquizzed.account;

import java.time.Duration;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * The cookie {@code sunquizzed-ask}: the next login from this browser must ask for a password, also
 * if Keycloak still knows someone there (ADR 0012). It is set by a logout and by a login that
 * failed after Keycloak had logged someone in, and removed by a login that succeeds. It proves
 * nothing.
 */
final class PasswordCookie {

	static final String NAME = "sunquizzed-ask";

	/** As long as browsers keep a cookie: it goes with a login, not with time. */
	private static final Duration AGE = Duration.ofDays(400);
	private static final String PATH = "/api/login";

	private PasswordCookie() {
	}

	static boolean isSet(HttpServletRequest request) {
		return Cookies.get(request, NAME) != null;
	}

	static void set(HttpServletRequest request, HttpServletResponse response) {
		Cookies.set(request, response, NAME, "1", PATH, AGE);
	}

	static void remove(HttpServletRequest request, HttpServletResponse response) {
		Cookies.set(request, response, NAME, "", PATH, Duration.ZERO);
	}
}
