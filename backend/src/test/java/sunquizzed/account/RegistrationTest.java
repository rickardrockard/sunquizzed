package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.BrokenBarrierException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import sunquizzed.account.Browser.User;

/** Who gets an account (ADR 0025). */
@ExtendWith(OutputCaptureExtension.class)
class RegistrationTest extends InviteTestBase {

	private static final List<String> MODES = List.of("open", "approval", "closed");

	@Test
	void withoutAnInviteANewUserGetsNothing(CapturedOutput output) {
		Quizzes.ownerless(jdbc, "From before");
		var admin = administrator();
		for (String mode : List.of("approval", "closed")) {
			choose(admin, mode);
			var browser = browser();
			var user = User.of("new-" + mode);

			assertThat(loginOf(browser, user)).isEqualTo("/?login=uninvited");

			assertThat(hasAccount(user.subject())).isFalse();
			assertThat(browser.get("/api/account").body()).isEqualTo("{\"lapsed\":true}");
			assertProblem(browser.get("/api/quizzes"), 401, "Unauthorized", "login_required");
		}
		assertThat(Quizzes.ownerless(jdbc)).containsExactly("From before");
		assertThat(output.getAll()).contains("A login was refused: no account and no invite")
				.doesNotContain("Could not write the account", "A login failed");
	}

	@Test
	void anAccountFromBeforeLogsInUnderEveryModeAndUsesUpNoInvite() {
		// As the migration leaves one: without an email address.
		var anna = browser().logIn("anna");
		var admin = administrator();
		for (String mode : MODES) {
			choose(admin, mode);
			var invite = make(admin, mode + "@example.com");
			var browser = browser();

			assertThat(loginOf(browser, anna)).isEqualTo("/");

			var again = browser();
			assertThat(open(again, invite.token()).statusCode()).isEqualTo(200);
			assertThat(loginOf(again, anna)).isEqualTo("/");
			assertThat(again.cookies).doesNotContainKey("sunquizzed-invite");
			assertThat(emailOf(anna.subject())).isEqualTo("null");
			assertThat(open(browser(), invite.token()).statusCode()).isEqualTo(200);
		}
		assertThat(rows()).isEqualTo(3);
	}

	@Test
	void aValidInviteGivesTheAccountAndItsAddressInEveryMode(CapturedOutput output) {
		var admin = administrator();
		for (String mode : MODES) {
			choose(admin, mode);
			var invite = make(admin, "Anna." + mode + "@Example.com");
			var browser = browser();
			var response = open(browser, invite.token());
			assertThat(response.body()).isEqualTo("{\"email\":\"Anna." + mode + "@Example.com\"}");
			var user = User.of("anna-" + mode);

			assertThat(loginOf(browser, user)).isEqualTo("/");

			assertThat(emailOf(user.subject())).isEqualTo("Anna." + mode + "@Example.com");
			assertThat(browser.cookies).doesNotContainKey("sunquizzed-invite");
			assertProblem(open(browser(), invite.token()), 404, "Not Found", "invite_not_found");
			assertThat(output.getAll()).contains("An account was made with the invite " + invite.id());
		}
		assertThat(rows()).isZero();
		var users = body(admin.get("/api/admin/users")).path("users");
		assertThat(users.valueStream().map(user -> user.path("email").asString()))
				.containsExactlyInAnyOrder("Anna.open@Example.com", "Anna.approval@Example.com",
						"Anna.closed@Example.com");
	}

	@Test
	void anInviteWithoutAnAddress() {
		var admin = administrator();
		var invite = make(admin, null);
		var browser = browser();

		assertThat(open(browser, invite.token()).body()).isEqualTo("{}");
		var user = User.of("bo");
		assertThat(loginOf(browser, user)).isEqualTo("/");

		assertThat(emailOf(user.subject())).isEqualTo("null");
		assertThat(rows()).isZero();
	}

	@Test
	void theCookieIsKeptFromScriptsAndRunsOut() {
		var admin = administrator();
		choose(admin, "closed");
		var invite = make(admin, null);
		var browser = browser();

		open(browser, invite.token());

		assertThat(browser.cookies.get("sunquizzed-invite").attributes())
				.contains("HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=14400");
		done(browser.get("/api/registration"));
		pass(Duration.ofHours(4));
		assertProblem(browser.get("/api/registration"), 403, "Forbidden", "registration_closed");
		// The invite itself goes on.
		assertThat(open(browser, invite.token()).statusCode()).isEqualTo(200);
	}

	@Test
	void theGateFollowsTheModeTheCookieAndTheRoom() {
		var admin = administrator();
		var invite = make(admin, null);
		var holder = browser();
		open(holder, invite.token());
		var forger = browser();
		forger.cookies.put("sunquizzed-invite", new Browser.Cookie("x".repeat(43), "/", List.of()));

		done(browser().get("/api/registration"));
		done(holder.get("/api/registration"));
		choose(admin, "approval");
		assertProblem(browser().get("/api/registration"), 403, "Forbidden", "invite_needed");
		assertProblem(forger.get("/api/registration"), 403, "Forbidden", "invite_needed");
		done(holder.get("/api/registration"));
		insertRequests(99);
		assertProblem(browser().get("/api/registration"), 403, "Forbidden", "invite_needed");
		jdbc.sql("INSERT INTO invite (id, email, requested_at) VALUES (gen_random_uuid(), 'z@example.com', now())")
				.update();
		assertProblem(browser().get("/api/registration"), 403, "Forbidden", "registration_closed");
		done(holder.get("/api/registration"));
		choose(admin, "closed");
		assertProblem(browser().get("/api/registration"), 403, "Forbidden", "registration_closed");
		done(holder.get("/api/registration"));
		assertThat(body(admin.get("/api/admin/overview")).path("requests").asInt()).isEqualTo(100);
	}

	@Test
	void registeringOpensTheFormAlsoAfterALogout() {
		var browser = browser();
		assertThat(browser.startLogin("/api/login/keycloak?register=true").parameters())
				.containsEntry("prompt", "create");
		assertThat(browser.startLogin("/api/login/keycloak?register=false").parameters())
				.doesNotContainKey("prompt");

		browser.logIn("anna");
		browser.logOut();

		assertThat(browser.startLogin().parameters()).containsEntry("prompt", "login");
		assertThat(browser.startLogin("/api/login/keycloak?register=true&language=sv").parameters())
				.containsEntry("prompt", "create")
				.containsEntry("ui_locales", "sv");
	}

	/** Two users with one link, whose logins arrive at the same moment. */
	@Test
	void oneLinkGivesOneAccount() throws Exception {
		var admin = administrator();
		choose(admin, "closed");
		try (var threads = Executors.newFixedThreadPool(4)) {
			for (int round = 0; round < 10; round++) {
				var invite = make(admin, "round-" + round + "@example.com");
				var first = browser();
				var second = browser();
				open(first, invite.token());
				open(second, invite.token());
				var one = User.of("one-" + round);
				var two = User.of("two-" + round);
				String firstCallback = first.callback(first.startLogin(), one);
				String secondCallback = second.callback(second.startLogin(), two);
				var together = new CyclicBarrier(2);
				keycloak.whileExchanging = () -> {
					try {
						together.await(10, TimeUnit.SECONDS);
					}
					catch (InterruptedException | BrokenBarrierException | TimeoutException failure) {
						throw new IllegalStateException(failure);
					}
				};

				var a = CompletableFuture.supplyAsync(() -> first.returnWith(firstCallback), threads);
				var b = CompletableFuture.supplyAsync(() -> second.returnWith(secondCallback), threads);
				var ends = List.of(a.get(20, TimeUnit.SECONDS), b.get(20, TimeUnit.SECONDS))
						.stream()
						.map(response -> response.headers().firstValue("location").orElseThrow())
						.toList();

				assertThat(ends).as("round %s", round).containsExactlyInAnyOrder("/", "/?login=uninvited");
				assertThat(hasAccount(one.subject())).isNotEqualTo(hasAccount(two.subject()));
				assertThat(rows()).isZero();
			}
		}
	}

	/** The commit fails, after the invite is taken and the address written. */
	@Test
	void anAccountThatCannotBeMadeLeavesTheInvite() {
		var admin = administrator();
		choose(admin, "closed");
		var invite = make(admin, "anna@example.com");
		var browser = browser();
		open(browser, invite.token());
		var anna = User.of("anna");
		jdbc.sql("""
				CREATE FUNCTION refuse_at_commit() RETURNS trigger LANGUAGE plpgsql
				AS 'BEGIN RAISE EXCEPTION ''refused''; END'""").update();
		try {
			jdbc.sql("""
					CREATE CONSTRAINT TRIGGER refuse_at_commit AFTER INSERT ON account
					DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_at_commit()""").update();

			assertThat(loginOf(browser, anna)).isEqualTo("/?login=failed");

			assertThat(hasAccount(anna.subject())).isFalse();
			assertThat(rows()).isOne();
		}
		finally {
			jdbc.sql("DROP FUNCTION refuse_at_commit CASCADE").update();
		}
		assertThat(browser.cookies).containsKey("sunquizzed-invite");
		assertThat(loginOf(browser, anna)).isEqualTo("/");
		assertThat(emailOf(anna.subject())).isEqualTo("anna@example.com");
		assertThat(rows()).isZero();
	}

	@Test
	void aLinkThatWasReplacedOrCancelledOrHasRunOutGivesNoAccount() {
		var admin = administrator();
		choose(admin, "closed");
		var replaced = make(admin, null);
		var cancelled = make(admin, null);
		var old = make(admin, null);
		var browsers = List.of(browser(), browser(), browser());
		open(browsers.get(0), replaced.token());
		open(browsers.get(1), cancelled.token());
		open(browsers.get(2), old.token());
		var fresh = made(admin.change("POST", "/api/admin/invites/" + replaced.id() + "/link", null));
		done(admin.change("POST", "/api/admin/invites/remove", "{\"ids\":[\"%s\"]}".formatted(cancelled.id())));

		assertThat(loginOf(browsers.get(0), User.of("replaced"))).isEqualTo("/?login=uninvited");
		assertThat(loginOf(browsers.get(1), User.of("cancelled"))).isEqualTo("/?login=uninvited");
		assertThat(open(browser(), fresh.token()).statusCode()).isEqualTo(200);
		pass(Duration.ofDays(14));
		// The browser has dropped the cookie by now, so it is given again.
		browsers.get(2).cookies.put("sunquizzed-invite", new Browser.Cookie(old.token(), "/", List.of()));
		assertThat(loginOf(browsers.get(2), User.of("late"))).isEqualTo("/?login=uninvited");
	}
}
