package sunquizzed.account;

import java.util.LinkedHashSet;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

import com.fasterxml.jackson.annotation.JsonInclude;

import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/** Who is logged in, and logging out: see "Accounts" in {@code docs/contracts/accounts.md}. */
@RestController
class AccountController {

	private final AccountRepository accounts;
	private final AccountService service;
	private final Keycloak keycloak;

	private final Administrator administrator;
	private final Google google;
	private final GoogleAfterReset afterReset;

	AccountController(AccountRepository accounts, AccountService service, Keycloak keycloak,
			Administrator administrator, Google google,
			GoogleAfterReset afterReset) {
		this.afterReset = afterReset;
		this.google = google;
		this.administrator = administrator;
		this.accounts = accounts;
		this.service = service;
		this.keycloak = keycloak;
	}

	@GetMapping("/api/account")
	@ApiResponse(responseCode = "200", description = "Logged in, or lapsed",
			content = @Content(mediaType = "application/json", schema = @Schema(implementation = Account.class)))
	@ApiResponse(responseCode = "204", description = "A guest, without Google", content = @Content)
	ResponseEntity<Account> account(@Parameter(hidden = true) @AuthenticationPrincipal AccountUser user,
			HttpServletRequest request) {
		if (user != null) {
			// Without an administrator in the environment there is nothing to administer (ADR 0031).
			Boolean admin = administrator.isSetUp() && accounts.isAdministrator(user.accountId()) ? true : null;
			return ResponseEntity.ok(new Account(user.username(), accounts.nickname(user.accountId()), null, admin,
					google.said()));
		}
		boolean lapsed = LoginCookie.get(request) != null;
		return lapsed || google.on()
				? ResponseEntity.ok(new Account(null, null, lapsed ? true : null, null, google.said()))
				: ResponseEntity.noContent().build();
	}

	/** Whether the user can log in with Google. There is no such path while Google is off. */
	@GetMapping("/api/account/google")
	Link link(@Parameter(hidden = true) @AuthenticationPrincipal AccountUser user) {
		if (user == null) {
			throw new ApiException(ErrorCode.LOGIN_REQUIRED);
		}
		return new Link(afterReset.linked(user.getName()));
	}

	/** Deletes the account with all that it has, and logs out everywhere. */
	@DeleteMapping("/api/account")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@Parameter(hidden = true) @AuthenticationPrincipal AccountUser user, HttpServletRequest request,
			HttpServletResponse response) {
		if (user == null) {
			throw new ApiException(ErrorCode.LOGIN_REQUIRED);
		}
		service.delete(user);
		forget(request, response);
	}

	/**
	 * Ends the login in the app and in Keycloak, also when ours is already over. Keycloak goes first:
	 * if it cannot be done there, nothing changes here either.
	 */
	@PostMapping("/api/logout")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void logout(@Parameter(hidden = true) @AuthenticationPrincipal AccountUser user, HttpServletRequest request,
			HttpServletResponse response) {
		var sessions = new LinkedHashSet<String>();
		if (user != null && LoginCookie.isSessionId(user.keycloakSession())) {
			sessions.add(user.keycloakSession());
		}
		String remembered = LoginCookie.get(request);
		if (remembered != null) {
			sessions.add(remembered);
		}
		keycloak.endSessions(sessions);
		forget(request, response);
	}

	/** Ends this browser's login, and makes its next one ask for a password. */
	private static void forget(HttpServletRequest request, HttpServletResponse response) {
		Sessions.end(request);
		SecurityContextHolder.clearContext();
		LoginCookie.set(request, response, null);
		PasswordCookie.set(request, response);
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Account(String username, String nickname, Boolean lapsed, Boolean administrator, Boolean google) {
	}

	record Link(boolean linked) {
	}
}
