package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** With {@code PUBLIC_URL} on https: closed until the administrator chooses. */
@TestPropertySource(properties = "PUBLIC_URL=https://quiz.example.com/")
class OnlineRegistrationTest extends AdminTest {

	@Test
	void aChoiceAtHomeNeverOpensTheAppOnline() {
		jdbc.sql("INSERT INTO registration (https, mode) VALUES (false, 'open')").update();
		var admin = administrator();

		assertProblem(browser().get("/api/registration"), 403, "Forbidden", "registration_closed");
		assertThat(loginOf(browser(), Browser.User.of("anna"))).isEqualTo("/?login=uninvited");
		var overview = body(admin.get("/api/admin/overview"));
		assertThat(overview.path("registration").asString()).isEqualTo("closed");
		assertThat(overview.path("online").asBoolean()).isTrue();
		// As the frontend makes the links of it.
		assertThat(overview.path("publicUrl").asString()).isEqualTo("https://quiz.example.com");

		choose(admin, "open");

		done(browser().get("/api/registration"));
		assertThat(jdbc.sql("SELECT mode FROM registration ORDER BY https").query(String.class).list())
				.containsExactly("open", "open");
		choose(admin, "approval");
		assertThat(jdbc.sql("SELECT mode FROM registration ORDER BY https").query(String.class).list())
				.containsExactly("open", "approval");
	}
}
