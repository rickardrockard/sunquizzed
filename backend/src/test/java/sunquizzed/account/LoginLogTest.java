package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

/** A failed login is in the log; what logs a browser in is not, nor in the metrics. */
@ExtendWith(OutputCaptureExtension.class)
class LoginLogTest extends AccountTest {

	@Test
	void theLogAndTheMetricsHoldNoSecretOfALogin(CapturedOutput output) {
		var browser = browser();
		browser.logIn("secrets");
		browser.get("/api/account");
		var other = browser();
		String callback = other.callback(other.startLogin(), Browser.User.of("failing"));
		keycloak.claims = claims -> claims.claim("nonce", "another");

		assertThat(other.returnWith(callback).headers().firstValue("location")).hasValue("/?login=failed");

		assertThat(output.getAll()).contains("A login failed:");
		String metrics = browser.get("/actuator/prometheus").body();
		assertThat(metrics).contains("sunquizzed_errors_total");
		String code = callback.substring(callback.indexOf("&code=") + 6);
		for (String secret : new String[] { code, FakeKeycloak.SECRET, browser.cookie("sunquizzed-session"),
				browser.cookie("XSRF-TOKEN"), postgres.getPassword() + "@" }) {
			assertThat(secret).isNotBlank();
			assertThat(output.getAll()).doesNotContain(secret);
			assertThat(metrics).doesNotContain(secret);
		}
		// An ID token, as any JWT, starts like this.
		assertThat(output.getAll()).doesNotContain("eyJ");
	}
}
