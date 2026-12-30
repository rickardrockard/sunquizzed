package sunquizzed.account;

import java.time.Duration;

import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.web.util.WebUtils;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/** The cookies that this module writes itself: {@code HttpOnly}, Lax, and Secure over HTTPS. */
final class Cookies {

	private Cookies() {
	}

	/** An age of zero removes the cookie. */
	static void set(HttpServletRequest request, HttpServletResponse response, String name, String value, String path,
			Duration age) {
		response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(name, value)
				.path(path)
				.maxAge(age)
				.httpOnly(true)
				.sameSite("Lax")
				.secure(request.isSecure())
				.build()
				.toString());
	}

	static String get(HttpServletRequest request, String name) {
		var cookie = WebUtils.getCookie(request, name);
		return cookie == null ? null : cookie.getValue();
	}
}
