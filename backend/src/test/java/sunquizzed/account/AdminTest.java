package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;

import org.springframework.test.context.TestPropertySource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The application with an administrator. */
@TestPropertySource(properties = { "ADMIN_USERNAME=root", "ADMIN_PASSWORD=" + AdminTest.PASSWORD })
abstract class AdminTest extends AccountTest {

	static final String PASSWORD = "correct horse battery";

	private static final JsonMapper JSON = JsonMapper.builder().build();

	static HttpResponse<String> tryAdmin(Browser browser, String username, String password) {
		return browser.change("POST", "/api/admin/login",
				"{\"username\":\"%s\",\"password\":\"%s\"}".formatted(username, password));
	}

	static void logInAsAdministrator(Browser browser) {
		var response = tryAdmin(browser, "root", PASSWORD);
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	Browser administrator() {
		var browser = browser();
		logInAsAdministrator(browser);
		return browser;
	}

	static void choose(Browser administrator, String mode) {
		var response = administrator.change("PUT", "/api/admin/registration", "{\"mode\":\"%s\"}".formatted(mode));
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	static JsonNode body(HttpResponse<String> response) {
		assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
		return JSON.readTree(response.body());
	}

	static void done(HttpResponse<String> response) {
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	/** Where a login of this user ends. */
	String loginOf(Browser browser, Browser.User user) {
		return browser.returnWith(browser.callback(browser.startLogin(), user))
				.headers()
				.firstValue("location")
				.orElseThrow();
	}

	boolean hasAccount(String subject) {
		return jdbc.sql("SELECT EXISTS (SELECT FROM account WHERE subject = ?)")
				.param(subject)
				.query(Boolean.class)
				.single();
	}
}
