package sunquizzed.account;

import javax.sql.DataSource;
import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.util.concurrent.TimeUnit;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Supplier;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import sunquizzed.account.Browser.User;
import tools.jackson.databind.JsonNode;

/** Invites that the administrator gives to users, who make the links (ADR 0025). */
@ExtendWith(OutputCaptureExtension.class)
class UserInviteTest extends InviteTestBase {

	@Autowired
	private Invites service;

	private final ExecutorService threads = Executors.newFixedThreadPool(20);

	/** A logged-in user and their browser. */
	@Autowired
	private DataSource database;

	private record Member(Browser browser, String subject) {
	}

	@BeforeEach
	void closed() {
		jdbc.sql("INSERT INTO registration (https, mode) VALUES (false, 'closed')").update();
	}

	@AfterEach
	void stopThreads() {
		threads.shutdownNow();
	}

	/** A user with an account, which registration being closed would not let them make. */
	private Member member(String name) {
		jdbc.sql("INSERT INTO account (id, subject, created_at) VALUES (gen_random_uuid(), ?, now())")
				.param("subject-" + name)
				.update();
		return again(name);
	}

	private Member again(String name) {
		var browser = browser();
		return new Member(browser, browser.logIn(name).subject());
	}

	private static HttpResponse<String> set(Browser admin, String user, String body) {
		return admin.change("PUT", "/api/admin/users/" + user + "/invites", body);
	}

	private void give(Member member, int left) {
		done(set(administrator(), member.subject(), "{\"left\":%d}".formatted(left)));
	}

	private static HttpResponse<String> tryMake(Member member) {
		return member.browser().change("POST", "/api/invites", null);
	}

	private static Made make(Member member) {
		var response = tryMake(member);
		assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
		return made(response);
	}

	private static HttpResponse<String> cancel(Member member, String id) {
		return member.browser().change("DELETE", "/api/invites/" + id, null);
	}

	private static JsonNode own(Member member) {
		return body(member.browser().get("/api/invites"));
	}

	private static int left(Member member) {
		return own(member).path("left").asInt();
	}

	private static List<String> ids(Member member) {
		return own(member).path("invites").valueStream().map(invite -> invite.path("id").asString()).toList();
	}

	/** Where a new user ends who opens the link and logs in. */
	private String use(Made invite, String name) {
		var browser = browser();
		var opened = open(browser, invite.token());
		return opened.statusCode() == 200 ? loginOf(browser, User.of(name)) : "not opened";
	}

	private <T> CompletableFuture<T> later(Supplier<T> call) {
		return CompletableFuture.supplyAsync(call, threads);
	}

	@Test
	void theAdministratorGivesANumberAndTheUserMakesAndCancelsLinks() {
		var anna = member("anna");
		assertThat(left(anna)).isZero();
		assertThat(ids(anna)).isEmpty();
		assertProblem(tryMake(anna), 409, "Conflict", "no_invites_left");

		give(anna, 2);
		var response = tryMake(anna);
		var first = made(response);
		assertThat(Quizzes.json(response, 201).propertyNames())
				.containsExactlyInAnyOrder("id", "token", "expiresAt");
		assertThat(Quizzes.json(response, 201).path("expiresAt").asString())
				.isEqualTo(clock.instant().plus(Duration.ofDays(14)).toString());
		pass(Duration.ofMinutes(1));
		var second = make(anna);
		assertProblem(tryMake(anna), 409, "Conflict", "no_invites_left");

		var listed = own(anna);
		assertThat(listed.propertyNames()).containsExactlyInAnyOrder("left", "invites");
		assertThat(listed.path("left").asInt()).isZero();
		assertThat(listed.path("invites").get(0).propertyNames()).containsExactlyInAnyOrder("id", "expiresAt");
		assertThat(ids(anna)).containsExactly(first.id(), second.id());

		done(cancel(anna, first.id()));
		assertThat(left(anna)).isOne();
		assertThat(ids(anna)).containsExactly(second.id());
		assertProblem(open(browser(), first.token()), 404, "Not Found", "invite_not_found");
		assertProblem(cancel(anna, first.id()), 404, "Not Found", "invite_not_found");
		assertProblem(cancel(anna, "x"), 404, "Not Found", "invite_not_found");
		assertThat(left(anna)).isOne();
	}

	@Test
	void theAdministratorSeesWhoMadeAnInviteAndCannotReplaceItsLink() {
		var anna = member("anna");
		give(anna, 3);
		var invite = make(anna);
		pass(Duration.ofSeconds(1));
		var admin = administrator();
		var other = make(admin, "friend@example.com");

		var listed = invites(admin);

		assertThat(listed.get(0).propertyNames()).containsExactlyInAnyOrder("id", "expiresAt", "from");
		assertThat(listed.get(0).path("from").asString()).isEqualTo(anna.subject());
		assertThat(listed.get(1).path("id").asString()).isEqualTo(other.id());
		assertThat(listed.get(1).has("from")).isFalse();
		assertThat(body(admin.get("/api/admin/overview")).path("requests").asInt()).isZero();
		assertProblem(admin.change("POST", "/api/admin/invites/" + invite.id() + "/link", null), 404, "Not Found",
				"invite_not_found");
		assertThat(open(browser(), invite.token()).statusCode()).isEqualTo(200);

		keycloak.register(anna.subject(), "anna");
		assertThat(body(admin.get("/api/admin/users")).path("users").get(0).path("invitesLeft").asInt())
				.isEqualTo(2);
		assertThat(body(admin.get("/api/admin/users/" + anna.subject())).path("invitesLeft").asInt()).isEqualTo(2);
	}

	@Test
	void anInviteFromAUserWorksOnceInEveryMode() {
		var anna = member("anna");
		give(anna, 3);
		var admin = administrator();
		for (String mode : List.of("closed", "approval", "open")) {
			choose(admin, mode);
			var invite = make(anna);
			var visitor = browser();
			var opened = open(visitor, invite.token());
			assertThat(opened.statusCode()).isEqualTo(200);
			assertThat(opened.body()).isEqualTo("{}");
			done(visitor.get("/api/registration"));

			assertThat(loginOf(visitor, User.of("friend-" + mode))).isEqualTo("/");

			assertThat(hasAccount("subject-friend-" + mode)).isTrue();
			assertThat(emailOf("subject-friend-" + mode)).isEqualTo("null");
			assertProblem(open(browser(), invite.token()), 404, "Not Found", "invite_not_found");
			assertProblem(cancel(anna, invite.id()), 404, "Not Found", "invite_not_found");
		}
		// Used ones are gone for good, and a friend starts with none.
		assertThat(left(anna)).isZero();
		assertThat(ids(anna)).isEmpty();
		assertThat(left(again("friend-open"))).isZero();
	}

	@Test
	void anAccountThatExistsDoesNotUseAnInviteUp() {
		var anna = member("anna");
		var bo = member("bo");
		give(anna, 1);
		var invite = make(anna);
		var browser = browser();
		open(browser, invite.token());

		assertThat(loginOf(browser, new User(bo.subject(), "bo", "session-bo-2"))).isEqualTo("/");

		assertThat(ids(anna)).containsExactly(invite.id());
	}

	@Test
	void oneThatRunsOutIsBackAlsoBeforeItIsDeleted() {
		var first = member("anna");
		give(first, 1);
		var invite = make(first);
		pass(Duration.ofDays(14).minusSeconds(1));
		var anna = again("anna");
		assertThat(left(anna)).isZero();
		assertThat(ids(anna)).containsExactly(invite.id());

		pass(Duration.ofSeconds(1));

		assertThat(left(anna)).isOne();
		assertThat(ids(anna)).isEmpty();
		assertProblem(open(browser(), invite.token()), 404, "Not Found", "invite_not_found");
		assertProblem(cancel(anna, invite.id()), 404, "Not Found", "invite_not_found");
		// The administrator's removal of one that has run out takes nothing.
		done(administrator().change("POST", "/api/admin/invites/remove",
				"{\"ids\":[\"%s\"]}".formatted(invite.id())));
		assertThat(left(anna)).isOne();
		make(anna);
		pass(Duration.ofDays(14));
		service.forgetExpired();
		assertThat(rows()).isZero();
		assertThat(left(again("anna"))).isOne();
	}

	@Test
	void oneThatTheAdministratorCancelsIsNotBack() {
		var anna = member("anna");
		give(anna, 3);
		var first = make(anna);
		var second = make(anna);

		done(administrator().change("POST", "/api/admin/invites/remove",
				"{\"ids\":[\"%s\",\"%s\"]}".formatted(first.id(), second.id())));

		assertThat(left(anna)).isOne();
		assertThat(ids(anna)).isEmpty();
		assertProblem(open(browser(), first.token()), 404, "Not Found", "invite_not_found");
	}

	@Test
	void theNumberSetIsWhatIsLeftBesideTheLinksThatWork() {
		var anna = member("anna");
		give(anna, 2);
		var first = make(anna);
		make(anna);

		give(anna, 0);
		assertThat(left(anna)).isZero();
		assertThat(ids(anna)).hasSize(2);
		done(cancel(anna, first.id()));
		assertThat(left(anna)).isOne();

		give(anna, 100);
		assertThat(left(anna)).isEqualTo(100);
	}

	@Test
	void theNumberIsFrom0To100AndForAUserWithAnAccount() {
		var anna = member("anna");
		var admin = administrator();
		for (String body : new String[] { "{}", "{\"left\":null}" }) {
			assertThat(set(admin, anna.subject(), body).body()).as(body).contains("\"/left\"", "required");
		}
		for (String body : new String[] { "{\"left\":-1}", "{\"left\":101}" }) {
			var response = set(admin, anna.subject(), body);
			assertThat(response.statusCode()).as(body).isEqualTo(400);
			assertThat(response.body()).as(body).contains("\"/left\"", "out_of_range");
		}
		for (String body : new String[] { "{\"left\":\"many\"}", "{\"left\":99999999999}" }) {
			assertThat(set(admin, anna.subject(), body).statusCode()).as(body).isEqualTo(400);
		}
		assertThat(left(anna)).isZero();

		keycloak.register("subject-waiting", "waiting");
		for (String user : new String[] { "subject-waiting", "subject-nobody", "a.b" }) {
			assertProblem(set(admin, user, "{\"left\":1}"), 404, "Not Found", "user_not_found");
		}
		var users = body(admin.get("/api/admin/users")).path("users");
		assertThat(users.get(0).path("account").asBoolean()).isFalse();
		assertThat(users.get(0).path("invitesLeft").asInt()).isZero();
		// Keycloak is not needed.
		keycloak.adminStatus = 500;
		done(set(admin, anna.subject(), "{\"left\":1}"));
		keycloak.adminStatus = 0;
		assertThat(left(anna)).isOne();
	}

	@Test
	void aUserNeitherSeesNorCancelsAnothers() {
		var anna = member("anna");
		var bo = member("bo");
		give(anna, 1);
		give(bo, 1);
		var invite = make(anna);
		var admins = make(administrator(), "friend@example.com");

		assertThat(ids(bo)).isEmpty();
		assertProblem(cancel(bo, invite.id()), 404, "Not Found", "invite_not_found");
		assertProblem(cancel(bo, admins.id()), 404, "Not Found", "invite_not_found");

		assertThat(left(bo)).isOne();
		assertThat(ids(anna)).containsExactly(invite.id());
		assertThat(rows()).isEqualTo(2);
	}

	@Test
	void deletingTheAccountCancelsItsInvites() {
		var own = member("deleted-self");
		var byAdmin = member("deleted-by-admin");
		give(own, 2);
		give(byAdmin, 2);
		var first = make(own);
		var second = make(byAdmin);
		var admin = administrator();

		done(own.browser().change("DELETE", "/api/account", null));
		keycloak.register(byAdmin.subject(), "deleted-by-admin");
		done(admin.change("DELETE", "/api/admin/users/" + byAdmin.subject(), null));

		assertProblem(open(browser(), first.token()), 404, "Not Found", "invite_not_found");
		assertProblem(open(browser(), second.token()), 404, "Not Found", "invite_not_found");
		assertThat(rows()).isZero();
	}

	@Test
	void linksMadeAtTheSameMomentAreNeverMoreThanTheUserHas() {
		var anna = member("anna");
		give(anna, 5);

		var sent = IntStream.range(0, 20).mapToObj(i -> later(() -> tryMake(anna))).toList();
		var answers = sent.stream().map(CompletableFuture::join).toList();

		assertThat(answers.stream().filter(answer -> answer.statusCode() == 201)).hasSize(5);
		assertThat(answers.stream().filter(answer -> answer.statusCode() == 409)).hasSize(15)
				.allSatisfy(answer -> assertThat(answer.body()).contains("no_invites_left"));
		assertThat(rows()).isEqualTo(5);
		assertThat(left(anna)).isZero();
	}

	@Test
	void twoLinksAskedForWhileTheAccountIsDeletedAreAnswered() throws Exception {
		// Of its own: a deleted user never comes back.
		var anna = member("leaving-with-links");
		give(anna, 5);
		CompletableFuture<HttpResponse<String>> first;
		CompletableFuture<HttpResponse<String>> deletion;
		CompletableFuture<HttpResponse<String>> second;
		try (var connection = database.getConnection(); var statement = connection.createStatement()) {
			connection.setAutoCommit(false);
			// Holds the first request where it has the account and is about to add its invite.
			statement.execute("LOCK TABLE invite IN SHARE MODE");
			first = later(() -> tryMake(anna));
			awaitWaiting(1);
			deletion = later(() -> anna.browser().change("DELETE", "/api/account", null));
			awaitWaiting(2);
			second = later(() -> tryMake(anna));
			awaitWaiting(3);
			connection.commit();
		}
		assertThat(first.get(10, TimeUnit.SECONDS).statusCode()).isEqualTo(201);
		assertThat(deletion.get(10, TimeUnit.SECONDS).statusCode()).isEqualTo(204);
		assertThat(second.get(10, TimeUnit.SECONDS).statusCode()).isEqualTo(401);
		assertThat(rows()).isZero();
	}

	@Test
	void aLinkUsedAndCancelledAtTheSameMomentIsOneOfTheTwo() {
		var anna = member("anna");
		var admin = administrator();
		for (int round = 0; round < 10; round++) {
			give(anna, 2);
			var invite = make(anna);
			var visitor = browser();
			open(visitor, invite.token());
			String friend = "cancel-race-" + round;
			boolean byAdmin = round % 2 == 1;

			var login = later(() -> loginOf(visitor, User.of(friend)));
			var cancelled = later(() -> byAdmin
					? admin.change("POST", "/api/admin/invites/remove", "{\"ids\":[\"%s\"]}".formatted(invite.id()))
					: cancel(anna, invite.id()));

			boolean used = login.join().equals("/");
			int status = cancelled.join().statusCode();
			assertThat(hasAccount("subject-" + friend)).isEqualTo(used);
			if (byAdmin) {
				assertThat(status).isEqualTo(204);
				// Either way it is gone for good.
				assertThat(left(anna)).isOne();
			}
			else {
				assertThat(status).isEqualTo(used ? 404 : 204);
				assertThat(left(anna)).isEqualTo(used ? 1 : 2);
			}
		}
	}

	@Test
	void linksUsedWhileOthersAreMadeAndTheNumberIsSet() {
		var anna = member("anna");
		give(anna, 5);
		var first = IntStream.range(0, 5).mapToObj(i -> make(anna)).toList();
		var admin = administrator();
		give(anna, 5);

		var logins = IntStream.range(0, 5)
				.mapToObj(i -> later(() -> use(first.get(i), "busy-" + i)))
				.toList();
		var made = IntStream.range(0, 10).mapToObj(i -> later(() -> tryMake(anna).statusCode())).toList();

		assertThat(logins.stream().map(CompletableFuture::join)).containsOnly("/");
		assertThat(made.stream().map(CompletableFuture::join).filter(status -> status == 201)).hasSize(5);
		assertThat(left(anna)).isZero();
		assertThat(ids(anna)).hasSize(5);
		done(set(admin, anna.subject(), "{\"left\":0}"));
		assertThat(jdbc.sql("SELECT invites FROM account WHERE subject = ?").param(anna.subject())
				.query(Integer.class)
				.single()).isEqualTo(5);
	}

	/** The login takes the invite and the deletion its maker: neither may wait for the other for ever. */
	@Test
	void theAccountDeletedWhileItsLinkIsUsed(CapturedOutput output) {
		for (int round = 0; round < 10; round++) {
			var maker = member("leaving-" + round);
			give(maker, 1);
			var invite = make(maker);
			var visitor = browser();
			open(visitor, invite.token());
			String friend = "arriving-" + round;

			var deletion = later(() -> maker.browser().change("DELETE", "/api/account", null));
			var login = later(() -> loginOf(visitor, User.of(friend)));

			done(deletion.join());
			var expected = new ArrayList<>(List.of("/", "/?login=uninvited"));
			assertThat(login.join()).isIn(expected);
			assertThat(hasAccount("subject-" + friend)).isEqualTo(login.join().equals("/"));
		}
		assertThat(rows()).isZero();
		assertThat(output.getAll()).doesNotContainIgnoringCase("deadlock");
	}

	@Test
	void theLogNamesTheInviteButNotItsToken(CapturedOutput output) {
		var anna = member("anna");
		give(anna, 1);
		var invite = make(anna);
		done(cancel(anna, invite.id()));

		assertThat(output.getAll())
				.contains("A user made the invite " + invite.id(), "A user cancelled the invite " + invite.id())
				.doesNotContain(invite.token());
	}
}
