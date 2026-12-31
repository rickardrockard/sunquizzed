package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.util.Set;

import org.junit.jupiter.api.Test;
import org.springframework.test.annotation.DirtiesContext;

import sunquizzed.account.Browser.User;

/** Without the variable nothing about Google is said or served (ADR 0035). */
// Closed after the class: each context that is kept holds connections of the one database.
@DirtiesContext
class GoogleOffTest extends AdminTest {

	@Test
	void nothingAboutGoogleIsSaidOrServed() {
		var browser = browser();
		assertThat(browser.get("/api/account").statusCode()).isEqualTo(204);
		assertThat(browser.get("/api/registration").statusCode()).isEqualTo(204);
		browser.logIn("g-off");
		assertThat(browser.get("/api/account").body()).isEqualTo("{\"username\":\"g-off\"}");
		assertProblem(browser.get("/api/account/google"), 404, "Not Found", "not_found");
		for (String asked : new String[] { "with=google", "connect=google" }) {
			assertThat(browser.startLogin("/api/login/keycloak?" + asked).parameters())
					.doesNotContainKeys("kc_idp_hint", "kc_action", "prompt");
		}
	}

	/** A link that was made while Google was on would be back with it. */
	@Test
	void aPasswordFromTheAdministratorStillRemovesALink() {
		User user = browser().logIn("g-off-reset");
		keycloak.links.put(user.subject(), Set.of("google"));

		body(administrator().change("POST", "/api/admin/users/" + user.subject() + "/password", null));

		assertThat(keycloak.links).isEmpty();
	}

	@Test
	void aLinkThatComesAfterAResetIsRemovedAndNobodyIsRefused() {
		User user = browser().logIn("g-off-late");
		body(administrator().change("POST", "/api/admin/users/" + user.subject() + "/password", null));
		keycloak.links.put(user.subject(), Set.of("google"));
		var browser = browser();

		var response = browser.returnWith(browser.callback(browser.startLogin(), user));

		assertThat(response.headers().firstValue("location")).hasValue("/");
		assertThat(keycloak.links).isEmpty();
	}
}
