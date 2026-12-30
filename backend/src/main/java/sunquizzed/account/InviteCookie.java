package sunquizzed.account;

import java.time.Duration;

import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * The cookie {@code sunquizzed-invite}: the token of an invite that this browser has opened, while
 * it goes to Keycloak and back (ADR 0025). Its path is that of the whole app, as nginx passes it on
 * to {@code GET /api/registration} from a page of Keycloak.
 */
final class InviteCookie {

	static final String NAME = "sunquizzed-invite";
	static final Duration AGE = Duration.ofHours(4);
	private static final String PATH = "/";

	private InviteCookie() {
	}

	/** The token, or null. It proves nothing before the database has been asked. */
	static String get(HttpServletRequest request) {
		return Cookies.get(request, NAME);
	}

	/** That of the request of this thread, or null. A login is asked without its request. */
	static String current() {
		return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes
				? get(attributes.getRequest())
				: null;
	}

	static void set(HttpServletRequest request, HttpServletResponse response, String token) {
		Cookies.set(request, response, NAME, token, PATH, AGE);
	}

	static void remove(HttpServletRequest request, HttpServletResponse response) {
		if (get(request) != null) {
			Cookies.set(request, response, NAME, "", PATH, Duration.ZERO);
		}
	}
}
