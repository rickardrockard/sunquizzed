package sunquizzed.account;

import java.time.Duration;
import java.util.ArrayList;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import sunquizzed.error.ApiException;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;

/** The administrator's login and logout: see "Administrator" in {@code docs/contracts/admin.md}. */
@RestController
class AdminController {

	static final String COOKIE = "sunquizzed-admin";

	private static final Logger log = LoggerFactory.getLogger(AdminController.class);

	private final Administrator administrator;

	AdminController(Administrator administrator) {
		this.administrator = administrator;
	}

	@PostMapping("/api/admin/login")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void logIn(@RequestBody Login login, HttpServletRequest request, HttpServletResponse response) {
		var errors = new ArrayList<FieldError>();
		if (TextChecks.isBlank(login.username())) {
			errors.add(FieldError.required("/username"));
		}
		if (TextChecks.isBlank(login.password())) {
			errors.add(FieldError.required("/password"));
		}
		ValidationFailedException.throwIfAny(errors);
		String session;
		try {
			session = administrator.logIn(login.username(), login.password(), request.getRemoteAddr());
		}
		catch (ApiException refused) {
			// Not the name that was given: it may be a password in the wrong field.
			log.warn("An administrator login from {} failed: {}",
					SecurityConfiguration.forLog(request.getRemoteAddr()), refused.code().code());
			throw refused;
		}
		// A session that the browser had before is over.
		administrator.logOut(Cookies.get(request, COOKIE));
		setCookie(request, response, session, Duration.ofSeconds(-1));
		log.info("The administrator logged in from {}", SecurityConfiguration.forLog(request.getRemoteAddr()));
	}

	@PostMapping("/api/admin/logout")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void logOut(HttpServletRequest request, HttpServletResponse response) {
		administrator.logOut(Cookies.get(request, COOKIE));
		setCookie(request, response, "", Duration.ZERO);
	}

	/** Strict, and only for the administrator's paths. A negative age lasts until the browser closes. */
	private static void setCookie(HttpServletRequest request, HttpServletResponse response, String value,
			Duration age) {
		response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(COOKIE, value)
				.path("/api/admin")
				.maxAge(age)
				.httpOnly(true)
				.sameSite("Strict")
				.secure(request.isSecure())
				.build()
				.toString());
	}

	record Login(String username, String password) {
	}
}
