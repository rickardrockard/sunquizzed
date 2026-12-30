package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** Without an administrator nothing is under {@code /api/admin}. */
@TestPropertySource(properties = { "ADMIN_USERNAME=root", "ADMIN_PASSWORD=too short" })
class NoAdministratorTest extends AccountTest {

	@Test
	void everyPathOfTheAdministratorIsNotFound() {
		var browser = browser();
		assertProblem(browser.get("/api/admin/overview"), 404, "Not Found", "not_found");
		assertProblem(browser.get("/api/admin/nothing"), 404, "Not Found", "not_found");
		assertProblem(browser.send("POST", "/api/admin/login", "{\"username\":\"root\",\"password\":\"too short\"}"),
				404, "Not Found", "not_found");
		assertProblem(browser.change("POST", "/api/admin/logout", null), 404, "Not Found", "not_found");
	}

	/** A mark from before does nothing while there is no administrator of the environment. */
	@Test
	void theMarkDoesNothingWithout() {
		var browser = browser();
		var user = browser.logIn("marked-before");
		jdbc.sql("UPDATE account SET administrator = true WHERE subject = ?").param(user.subject()).update();

		assertProblem(browser.get("/api/admin/overview"), 404, "Not Found", "not_found");
		assertThat(browser.get("/api/account").body()).isEqualTo("{\"username\":\"marked-before\"}");
	}
}
