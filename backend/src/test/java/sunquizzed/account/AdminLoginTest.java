package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.time.Duration;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

/** The administrator's login over HTTP (ADR 0024). */
@ExtendWith(OutputCaptureExtension.class)
class AdminLoginTest extends AdminTest {

	@Test
	void theCookieIsStrictAndOnlyForTheAdministratorsPaths(CapturedOutput output) {
		var browser = browser();
		// Any answer brings the token that a change needs, also a refusal.
		assertProblem(browser.get("/api/admin/overview"), 401, "Unauthorized", "admin_login_required");
		assertThat(browser.cookie("XSRF-TOKEN")).isNotBlank();

		logInAsAdministrator(browser);

		var cookie = browser.cookies.get("sunquizzed-admin");
		assertThat(cookie.path()).isEqualTo("/api/admin");
		assertThat(cookie.attributes()).contains("HttpOnly", "SameSite=Strict").doesNotContain("Secure");
		assertThat(browser.get("/api/admin/overview").statusCode()).isEqualTo(200);
		assertThat(output.getAll()).contains("The administrator logged in from 127.0.0.1")
				.doesNotContain(cookie.value()).doesNotContain(PASSWORD);
		var copy = browser.copy();
		done(browser.change("POST", "/api/admin/logout", null));
		assertThat(browser.cookies).doesNotContainKey("sunquizzed-admin");
		// The session is over, not only forgotten by the browser.
		assertProblem(copy.get("/api/admin/overview"), 401, "Unauthorized", "admin_login_required");
		done(browser().change("POST", "/api/admin/logout", null));
	}

	@Test
	void aSessionEndsWhenIdleAndAfterTwelveHours() {
		var idle = administrator();
		pass(Duration.ofMinutes(29));
		assertThat(idle.get("/api/admin/overview").statusCode()).isEqualTo(200);
		pass(Duration.ofMinutes(30));
		assertProblem(idle.get("/api/admin/overview"), 401, "Unauthorized", "admin_login_required");

		var busy = administrator();
		for (int i = 0; i < 24; i++) {
			assertThat(busy.get("/api/admin/overview").statusCode()).isEqualTo(200);
			pass(Duration.ofMinutes(29));
		}
		pass(Duration.ofMinutes(24));
		assertProblem(busy.get("/api/admin/overview"), 401, "Unauthorized", "admin_login_required");
	}

	@Test
	void fiveWrongPasswordsLockTheAddressForAQuarter() {
		var browser = browser();
		for (int i = 0; i < 5; i++) {
			assertProblem(tryAdmin(browser, "root", "wrong"), 403, "Forbidden", "wrong_password");
		}
		assertProblem(tryAdmin(browser, "root", PASSWORD), 429, "Too Many Requests", "too_many_attempts");
		pass(Duration.ofMinutes(15));
		logInAsAdministrator(browser);
	}

	@Test
	void aLockedAddressIsLoggedOnceForEachLock(CapturedOutput output) {
		var browser = browser();
		for (int lock = 1; lock <= 2; lock++) {
			for (int i = 0; i < 5; i++) {
				tryAdmin(browser, "root", "wrong");
			}
			for (int i = 0; i < 3; i++) {
				assertProblem(tryAdmin(browser, "root", "wrong"), 429, "Too Many Requests", "too_many_attempts");
			}
			assertThat(output.getAll().split("failed: too_many_attempts", -1)).hasSize(lock + 1);
			pass(Duration.ofMinutes(15));
		}
	}

	@Test
	void aBodyWithoutNameOrPasswordIsRefused() {
		var response = browser().change("POST", "/api/admin/login", "{}");
		assertThat(response.statusCode()).isEqualTo(400);
		assertThat(response.body()).contains("validation_failed", "/username", "/password");
		assertProblem(browser().change("POST", "/api/admin/login", "{\"username\":1}"), 400, "Bad Request",
				"malformed_request");
	}
}
