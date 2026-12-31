package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.time.Duration;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.TestPropertySource;

import sunquizzed.account.Browser.Started;
import sunquizzed.account.Browser.User;

/** Login with Google, turned on (ADR 0035). Keycloak's side of it is tested in the browser tests. */
// Closed after the class: each context that is kept holds connections of the one database.
@DirtiesContext
@TestPropertySource(properties = "GOOGLE_CLIENT_ID=123.apps.googleusercontent.com")
class GoogleTest extends AdminTest {

	private static final String LOGIN = "/api/login/keycloak";

	/** A request that the browser says comes from here, or from there; null for one that says nothing. */
	private static Started press(Browser browser, String path, String from) {
		var response = from == null ? browser.get(path) : browser.send("GET", path, null, "Sec-Fetch-Site", from);
		assertThat(response.statusCode()).isEqualTo(302);
		return new Started(response.headers().firstValue("location").orElseThrow(), java.util.Map.of());
	}

	@Test
	void theAccountAndTheRegistrationSayThatItIsOn() {
		var browser = browser();
		assertThat(browser.get("/api/account").body()).isEqualTo("{\"google\":true}");
		var may = browser.get("/api/registration");
		assertThat(may.statusCode()).isEqualTo(200);
		assertThat(may.body()).isEqualTo("{\"google\":true}");

		browser.logIn("g-says");
		assertThat(browser.get("/api/account").body()).isEqualTo("{\"username\":\"g-says\",\"google\":true}");

		pass(Duration.ofHours(12));
		assertThat(browser.get("/api/account").body()).isEqualTo("{\"lapsed\":true,\"google\":true}");
	}

	@Test
	void withGoogleGoesStraightThere() {
		var browser = browser();
		assertThat(browser.startLogin(LOGIN + "?with=google").parameters()).containsEntry("kc_idp_hint", "google")
				.doesNotContainKey("kc_action");
		assertThat(browser.startLogin(LOGIN).parameters()).doesNotContainKey("kc_idp_hint");
		assertThat(browser.startLogin(LOGIN + "?with=other").parameters()).doesNotContainKey("kc_idp_hint");
	}

	@Test
	void linkingIsAskedForByALoggedInUsersOwnPressAndThePasswordIsAskedFor() {
		var browser = browser();
		String connect = LOGIN + "?connect=google";
		assertThat(browser.startLogin(connect).parameters()).doesNotContainKeys("kc_action", "prompt");

		browser.logIn("g-press");
		for (String from : new String[] { "same-origin", null }) {
			assertThat(press(browser, connect, from).location()).contains("kc_action=idp_link:google", "prompt=login");
		}
		// A link that someone else sends: in a mail, on their site, or on another of the same domain.
		for (String from : new String[] { "none", "cross-site", "same-site" }) {
			assertThat(press(browser, connect, from).location()).doesNotContain("kc_action", "prompt");
		}

		pass(Duration.ofHours(12));
		assertThat(press(browser, connect, "same-origin").location()).doesNotContain("kc_action");
	}

	@Test
	void theReturnFromLinkingSaysOnMyAccountHowItWent() {
		var browser = browser();
		User user = browser.logIn("g-return");
		for (String status : new String[] { "success", "cancelled", "error" }) {
			var login = browser.startLogin(LOGIN + "?connect=google");
			var response = browser.returnWith(browser.callback(login, user) + "&kc_action_status=" + status);
			assertThat(response.headers().firstValue("location")).hasValue("/account?google=" + status);
		}
		var response = browser.returnWith(
				browser.callback(browser.startLogin(), user) + "&kc_action_status=%2F%2Felsewhere");
		assertThat(response.headers().firstValue("location")).hasValue("/");
	}

	@Test
	void myAccountSaysWhetherGoogleIsLinked() {
		assertProblem(browser().get("/api/account/google"), 401, "Unauthorized", "login_required");
		var browser = browser();
		User user = browser.logIn("g-linked");
		assertThat(browser.get("/api/account/google").body()).isEqualTo("{\"linked\":false}");

		keycloak.links.put(user.subject(), Set.of("other"));
		assertThat(browser.get("/api/account/google").body()).isEqualTo("{\"linked\":false}");
		keycloak.links.put(user.subject(), Set.of("google"));
		assertThat(browser.get("/api/account/google").body()).isEqualTo("{\"linked\":true}");

		keycloak.adminStatus = 500;
		assertProblem(browser.get("/api/account/google"), 503, "Service Unavailable", "login_unavailable");
	}

	@Test
	void aPasswordFromTheAdministratorRemovesTheLink() {
		User user = browser().logIn("g-reset");
		User other = browser().logIn("g-reset-other");
		keycloak.links.put(user.subject(), Set.of("google"));
		keycloak.links.put(other.subject(), Set.of("google"));
		var admin = administrator();
		String reset = "/api/admin/users/" + user.subject() + "/password";

		body(admin.change("POST", reset, null));

		assertThat(keycloak.links).containsOnlyKeys(other.subject());
		assertThat(keycloak.loggedOut).containsExactly(user.subject());
		// Without a link, the same.
		body(admin.change("POST", reset, null));
	}

	private static final String RELINK = "/?login=relink";

	private static String returnOf(Browser browser, Started login, User user, String more) {
		return browser.returnWith(browser.callback(login, user) + more).headers().firstValue("location").orElseThrow();
	}

	private void newPassword(User user) {
		body(administrator().change("POST", "/api/admin/users/" + user.subject() + "/password", null));
		pass(Duration.ofSeconds(1));
	}

	@Test
	void aLinkThatComesAfterAResetIsRemovedAndItsLoginRefused() {
		User user = browser().logIn("g-after");
		newPassword(user);
		keycloak.links.put(user.subject(), Set.of("google"));
		keycloak.loggedOut.clear();
		var browser = browser();

		assertThat(returnOf(browser, browser.startLogin(), user, "")).isEqualTo(RELINK);

		assertThat(keycloak.links).isEmpty();
		assertThat(keycloak.loggedOut).containsExactly(user.subject());
		assertProblem(browser.get("/api/quizzes"), 401, "Unauthorized", "login_required");
		// Without the link the same user logs in, and a link that comes days later counts no more: what
		// is remembered is in the database.
		assertThat(returnOf(browser, browser.startLogin(), user, "")).isEqualTo("/");
		pass(Duration.ofDays(3));
		keycloak.links.put(user.subject(), Set.of("google"));
		var later = browser();
		assertThat(returnOf(later, later.startLogin(), user, "")).isEqualTo(RELINK);
	}

	/** Who only says that it was linked, or did not press the button after the reset, is not believed. */
	@Test
	void onlyTheAppsOwnLinkingAfterTheResetCounts() {
		var early = browser();
		User user = early.logIn("g-count");
		Started before = early.startLogin(LOGIN + "?connect=google");
		pass(Duration.ofSeconds(1));
		newPassword(user);
		keycloak.links.put(user.subject(), Set.of("google"));
		assertThat(returnOf(early, before, user, "&kc_action_status=success")).isEqualTo(RELINK);

		keycloak.links.put(user.subject(), Set.of("google"));
		var browser = browser();
		assertThat(returnOf(browser, browser.startLogin(), user, "&kc_action_status=success")).isEqualTo(RELINK);

		// The real one: logged in with the new password, then the button.
		assertThat(returnOf(browser, browser.startLogin(), user, "")).isEqualTo("/");
		Started connect = browser.startLogin(LOGIN + "?connect=google");
		keycloak.links.put(user.subject(), Set.of("google"));
		assertThat(returnOf(browser, connect, user, "&kc_action_status=success")).isEqualTo("/account?google=success");
		assertThat(browser.get("/api/account/google").body()).isEqualTo("{\"linked\":true}");
		var later = browser();
		assertThat(returnOf(later, later.startLogin(), user, "")).isEqualTo("/");
		assertThat(keycloak.links).containsKey(user.subject());
	}

	@Test
	void aLinkingCountsOnlyForTheUserWhoBeganIt() {
		User user = browser().logIn("g-owner");
		newPassword(user);
		keycloak.links.put(user.subject(), Set.of("google"));
		var browser = browser();
		browser.logIn("g-other");
		Started connect = browser.startLogin(LOGIN + "?connect=google");

		assertThat(returnOf(browser, connect, user, "&kc_action_status=success")).isEqualTo(RELINK);
		assertThat(keycloak.links).isEmpty();
	}

	@Test
	void myAccountRemovesALinkThatDoesNotCount() {
		var browser = browser();
		User user = browser.logIn("g-read");
		newPassword(user);
		assertThat(returnOf(browser, browser.startLogin(), user, "")).isEqualTo("/");
		keycloak.links.put(user.subject(), Set.of("google"));

		assertThat(browser.get("/api/account/google").body()).isEqualTo("{\"linked\":false}");
		assertThat(keycloak.links).isEmpty();
	}

	@Test
	void afterAResetNoLoginWhileTheLinkCannotBeRead() {
		User user = browser().logIn("g-away");
		newPassword(user);
		var browser = browser();
		Started login = browser.startLogin();
		keycloak.adminStatus = 500;

		assertThat(returnOf(browser, login, user, "")).isEqualTo("/?login=failed");
		assertProblem(browser.get("/api/quizzes"), 401, "Unauthorized", "login_required");
	}

	@Test
	void aDeletionForgetsTheReset() {
		User user = browser().logIn("g-gone");
		newPassword(user);

		done(administrator().change("DELETE", "/api/admin/users/" + user.subject(), null));

		assertThat(jdbc.sql("SELECT count(*) FROM password_reset").query(Integer.class).single()).isZero();
	}
}
