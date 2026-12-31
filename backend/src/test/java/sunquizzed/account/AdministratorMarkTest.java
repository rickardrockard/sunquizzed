package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.time.Duration;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import sunquizzed.account.Browser.User;

/** Users who are administrators by the mark on their account (ADR 0031). */
@ExtendWith(OutputCaptureExtension.class)
class AdministratorMarkTest extends AdminTest {

	private static void mark(Browser by, User user, boolean administrator) {
		done(by.change("PUT", path(user), "{\"administrator\":%s}".formatted(administrator)));
	}

	private static String path(User user) {
		return "/api/admin/users/" + user.subject() + "/administrator";
	}

	private static void closed(Browser browser) {
		assertProblem(browser.get("/api/admin/overview"), 401, "Unauthorized", "admin_login_required");
	}

	private static boolean saysAdministrator(Browser browser) {
		return browser.get("/api/account").body().contains("\"administrator\":true");
	}

	@Test
	void aMarkedUserIsAdministratorInTheSessionThatIsOpenUntilTheMarkIsTaken(CapturedOutput output) {
		var anna = browser();
		var annaUser = anna.logIn("mark-anna");
		var bo = browser();
		var boUser = bo.logIn("mark-bo");
		var first = administrator();
		closed(anna);
		assertThat(saysAdministrator(anna)).isFalse();

		mark(first, annaUser, true);

		assertThat(saysAdministrator(anna)).isTrue();
		assertThat(body(anna.get("/api/admin/overview")).path("ownLogin").asBoolean()).isTrue();
		assertThat(body(first.get("/api/admin/overview")).has("ownLogin")).isFalse();
		assertThat(body(anna.get("/api/admin/users/" + annaUser.subject())).path("administrator").asBoolean()).isTrue();
		assertThat(body(anna.get("/api/admin/users")).path("users"))
				.filteredOn(user -> user.path("administrator").asBoolean())
				.extracting(user -> user.path("id").asString())
				.contains(annaUser.subject())
				.doesNotContain(boUser.subject());
		// One administrator by mark makes and removes another, and does what the first one does.
		mark(anna, boUser, true);
		assertThat(bo.get("/api/admin/overview").statusCode()).isEqualTo(200);
		choose(anna, "closed");
		assertThat(output.getAll()).contains(
				"Administrator mark-anna (%s): PUT %s gave 204".formatted(annaUser.subject(), path(boUser)),
				"The administrator: PUT " + path(annaUser) + " gave 204");
		// The host is a host as before.
		assertThat(anna.get("/api/quizzes").statusCode()).isEqualTo(200);

		mark(bo, annaUser, false);

		closed(anna);
		assertProblem(anna.change("PUT", path(annaUser), "{\"administrator\":true}"), 401, "Unauthorized",
				"admin_login_required");
		assertThat(saysAdministrator(anna)).isFalse();
		assertThat(anna.get("/api/quizzes").statusCode()).isEqualTo(200);
	}

	/** The page asks for its lists all at once, each request with the cookies that it had before. */
	@Test
	void requestsOfAnAdministratorLeaveTheSessionAndTheTokenAsTheyAre() {
		var anna = browser();
		var user = anna.logIn("mark-together");
		var first = administrator();
		mark(first, user, true);
		anna.get("/api/admin/overview");
		String session = anna.cookie("sunquizzed-session");
		String token = anna.cookie("XSRF-TOKEN");
		var together = anna.copy();

		for (String list : new String[] { "overview", "invites", "users", "question-types" }) {
			assertThat(anna.get("/api/admin/" + list).statusCode()).as(list).isEqualTo(200);
			assertThat(together.copy().get("/api/admin/" + list).statusCode()).as(list).isEqualTo(200);
		}

		assertThat(anna.cookie("sunquizzed-session")).isEqualTo(session);
		assertThat(anna.cookie("XSRF-TOKEN")).isEqualTo(token);
		// The environment's administrator has a token too.
		String other = first.cookie("XSRF-TOKEN");
		first.get("/api/admin/overview");
		assertThat(first.cookie("XSRF-TOKEN")).isEqualTo(other);
	}

	@Test
	void theLogTellsALostSessionFromAMissingCookie(CapturedOutput output) {
		var anna = browser();
		anna.logIn("mark-lost");
		var copy = anna.copy();
		assertThat(anna.logOut().statusCode()).isEqualTo(204);

		assertProblem(copy.get("/api/quizzes"), 401, "Unauthorized", "login_required");
		closed(copy.copyWithout("sunquizzed-session"));
		assertProblem(browser().get("/api/games"), 401, "Unauthorized", "login_required");

		assertThat(output.getAll()).contains(
				"Refused GET /api/quizzes as not logged in: its session cookie is of no session here",
				"Refused GET /api/admin/overview as not logged in: it brought no session cookie")
				// A guest is not one who has lost a login.
				.doesNotContain("Refused GET /api/games", copy.cookie("sunquizzed-session"));
	}

	@Test
	void aChangeByAMarkedUserNeedsTheHeader() {
		var anna = browser();
		var user = anna.logIn("mark-header");
		mark(administrator(), user, true);

		assertProblem(anna.send("PUT", path(user), "{\"administrator\":false}"), 403, "Forbidden", "csrf_failed");
		assertThat(saysAdministrator(anna)).isTrue();
	}

	@Test
	void aLoginThatIsOverOpensNothing() {
		var anna = browser();
		var user = anna.logIn("mark-lapsed");
		mark(administrator(), user, true);
		var copy = anna.copy();

		pass(Duration.ofHours(12));

		closed(copy);
		assertThat(saysAdministrator(anna)).isFalse();
	}

	@Test
	void loggingOutEndsIt() {
		var anna = browser();
		var user = anna.logIn("mark-logout");
		mark(administrator(), user, true);
		var copy = anna.copy();

		assertThat(anna.logOut().statusCode()).isEqualTo(204);

		closed(copy);
	}

	@Test
	void aResetPasswordTakesTheMarkAlsoForLaterLogins() {
		var anna = browser();
		var user = anna.logIn("mark-reset");
		var first = administrator();
		mark(first, user, true);

		body(first.change("POST", "/api/admin/users/" + user.subject() + "/password", null));

		closed(anna);
		assertThat(loginOf(anna, new User(user.subject(), "mark-reset", "session-new"))).isEqualTo("/");
		closed(anna);
		assertThat(saysAdministrator(anna)).isFalse();
	}

	@Test
	void aDeletedUserIsNoAdministrator() {
		var anna = browser();
		var user = anna.logIn("mark-deleted");
		var first = administrator();
		mark(first, user, true);

		done(anna.change("DELETE", "/api/admin/users/" + user.subject(), null));

		closed(anna);
		assertThat(hasAccount(user.subject())).isFalse();
	}

	@Test
	void onlyOneWithAnAccountCanBeMarkedAndTheValueIsRequired() {
		var first = administrator();
		keycloak.register("mark-none", "mark-none");

		for (String id : new String[] { "mark-none", "nobody" }) {
			assertProblem(first.change("PUT", "/api/admin/users/" + id + "/administrator", "{\"administrator\":true}"),
					404, "Not Found", "user_not_found");
		}
		var missing = first.change("PUT", "/api/admin/users/mark-none/administrator", "{}");
		assertThat(missing.statusCode()).isEqualTo(400);
		assertThat(missing.body()).contains("validation_failed", "/administrator", "required");
	}
}
