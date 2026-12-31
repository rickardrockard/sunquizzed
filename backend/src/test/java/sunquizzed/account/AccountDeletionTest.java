package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.create;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.account.Quizzes.rename;
import static sunquizzed.account.Quizzes.startGame;
import static sunquizzed.account.Quizzes.titles;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.IntStream;

import javax.sql.DataSource;

import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.system.CapturedOutput;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Deleting an account: everything or nothing, here and in Keycloak. */
@ExtendWith(OutputCaptureExtension.class)
class AccountDeletionTest extends AccountTest {

	@Autowired
	DataSource database;

	@Autowired
	UserDeletions deletions;

	private List<String> marked() {
		return jdbc.sql("SELECT subject FROM keycloak_deletion").query(String.class).list();
	}

	private static void assertRefused(Browser browser, Browser.User user) {
		var response = browser.returnWith(browser.callback(browser.startLogin(), user));
		assertThat(response.headers().firstValue("location")).hasValue("/?login=failed");
	}

	/** A name of its own for each test: a deleted user of Keycloak never comes back. */
	private static Browser.User unique(String name) {
		return Browser.User.of(name + "-" + UUID.randomUUID());
	}

	private void logIn(Browser browser, Browser.User user) {
		var response = browser.returnWith(browser.callback(browser.startLogin(), user));
		assertThat(response.headers().firstValue("location")).hasValue("/");
	}

	private Browser loggedIn(Browser.User user) {
		var browser = browser();
		logIn(browser, user);
		return browser;
	}

	private static HttpResponse<String> delete(Browser browser) {
		return browser.change("DELETE", "/api/account", null);
	}

	private long count(String table) {
		return jdbc.sql("SELECT count(*) FROM " + table).query(Long.class).single();
	}

	@Test
	void theAccountItsQuizzesAndItsUserGo() {
		var anna = unique("anna");
		var browser = loggedIn(anna);
		create(browser, "One");
		create(browser, "Two");
		var bo = loggedIn(unique("bo"));
		create(bo, "Bo's");

		var response = delete(browser);

		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
		assertThat(keycloak.deleted).containsExactly(anna.subject());
		assertThat(count("account")).isOne();
		assertThat(count("quiz")).isOne();
		assertThat(count("question")).isOne();
		assertThat(titles(bo)).containsExactly("Bo's");
		assertThat(browser.cookie("sunquizzed-login")).isNull();
		assertThat(response.headers().allValues("set-cookie"))
				.anyMatch(cookie -> cookie.startsWith("sunquizzed-login=;") && cookie.contains("Max-Age=0"))
				.anyMatch(cookie -> cookie.startsWith("sunquizzed-ask=1;"));
		assertThat(browser.get("/api/account").statusCode()).isEqualTo(204);
	}

	@Test
	void everySessionOfTheAccountEnds() {
		var anna = unique("anna");
		var here = loggedIn(anna);
		var elsewhere = loggedIn(anna);
		var bo = loggedIn(unique("bo"));
		assertThat(titles(elsewhere)).isEmpty();

		assertThat(delete(here).statusCode()).isEqualTo(204);

		assertProblem(elsewhere.get("/api/quizzes"), 401, "Unauthorized", "login_required");
		assertProblem(elsewhere.change("POST", "/api/quizzes", "{\"title\":\"Q\"}"), 401, "Unauthorized",
				"login_required");
		assertProblem(delete(elsewhere), 401, "Unauthorized", "login_required");
		assertThat(titles(bo)).isEmpty();
	}

	@Test
	void itNeedsLoginAndTheHeader() {
		var browser = loggedIn(unique("anna"));
		browser.get("/api/account");

		assertProblem(browser.send("DELETE", "/api/account", null), 403, "Forbidden", "csrf_failed");
		assertProblem(delete(browser()), 401, "Unauthorized", "login_required");
		pass(Duration.ofHours(12));
		assertProblem(delete(browser), 401, "Unauthorized", "login_required");

		assertThat(keycloak.deleted).isEmpty();
		assertThat(count("account")).isOne();
	}

	/** The mark is kept until Keycloak has done its part, whatever it answers meanwhile. */
	@Test
	void theDeletionIsFinishedLaterIfKeycloakRefuses(CapturedOutput output) {
		var anna = unique("anna");
		var browser = loggedIn(anna);
		var elsewhere = loggedIn(anna);
		create(browser, "Gone");
		for (int status : new int[] { 500, 403 }) {
			keycloak.deleteStatus = status;
			if (status == 500) {
				assertThat(delete(browser).statusCode()).isEqualTo(204);
			}
			else {
				deletions.finishAll();
			}
			assertThat(marked()).containsExactly(anna.subject());
			assertThat(count("account")).isZero();
			assertThat(count("quiz")).isZero();
		}
		assertThat(browser.cookie("sunquizzed-login")).isNull();
		assertProblem(elsewhere.get("/api/quizzes"), 401, "Unauthorized", "login_required");
		// Keycloak still has the user, and lets it in; the app does not.
		assertRefused(browser(), anna);
		assertThat(count("account")).isZero();

		// Each try says why in one line, without the trace of where it was.
		assertThat(output.getAll()).contains("Keycloak did not delete users: ")
				.doesNotContain("at sunquizzed.account.Keycloak");

		keycloak.deleteStatus = 204;
		deletions.finishAll();

		assertThat(keycloak.deleted).containsExactly(anna.subject());
		assertThat(marked()).isEmpty();
	}

	@Test
	void theRequestDoesNotWaitLongForKeycloak() {
		var anna = unique("anna");
		var browser = loggedIn(anna);
		keycloak.stall();
		long before = System.nanoTime();

		assertThat(delete(browser).statusCode()).isEqualTo(204);

		assertThat(Duration.ofNanos(System.nanoTime() - before)).isLessThan(Duration.ofSeconds(6));
		assertThat(marked()).containsExactly(anna.subject());
		keycloak.reset();
		deletions.finishAll();
		assertThat(marked()).isEmpty();
	}

	@Test
	void someoneWithTheSameNameAfterwardsGetsNothingOfIt() {
		var name = "anna-" + UUID.randomUUID();
		var browser = loggedIn(Browser.User.of(name));
		create(browser, "Gone");
		keycloak.deleteStatus = 500;
		assertThat(delete(browser).statusCode()).isEqualTo(204);
		keycloak.deleteStatus = 204;
		deletions.finishAll();

		// Keycloak gives a user who registers again an id of its own.
		var again = loggedIn(new Browser.User(UUID.randomUUID().toString(), name, UUID.randomUUID().toString()));

		assertThat(titles(again)).isEmpty();
		assertThat(again.get("/api/results/played").body()).isEqualTo("{\"games\":[]}");
		assertThat(again.get("/api/results/hosted").body()).isEqualTo("{\"games\":[]}");
		assertThat(count("account")).isOne();
	}

	/** The return was on its way all the time that the account was being deleted. */
	@Test
	void aLoginThatArrivesAfterwardsDoesNotMakeANewAccount() {
		var anna = unique("anna");
		var here = loggedIn(anna);
		var late = browser();
		var callback = late.callback(late.startLogin(), anna);
		assertThat(delete(here).statusCode()).isEqualTo(204);
		assertThat(marked()).isEmpty();

		assertThat(late.returnWith(callback).headers().firstValue("location")).hasValue("/?login=failed");

		assertThat(count("account")).isZero();
	}

	/** As a second request that was let in before the first one ended the session. */
	@Test
	void manySessionsCanDeleteTheAccountAtTheSameInstant() {
		var anna = unique("anna");
		var sessions = IntStream.range(0, 8).mapToObj(i -> loggedIn(anna)).toList();
		sessions.forEach(session -> session.get("/api/account"));

		try (var threads = Executors.newCachedThreadPool()) {
			var responses = sessions.stream()
					.map(session -> CompletableFuture.supplyAsync(() -> delete(session), threads))
					.toList();
			assertThat(responses).allSatisfy(response -> assertThat(
					response.orTimeout(15, TimeUnit.SECONDS).join().statusCode()).isIn(204, 401));
		}

		assertThat(count("account")).isZero();
		assertThat(marked()).isEmpty();
		assertThat(keycloak.deleted).contains(anna.subject());
	}

	/** As after an answer of Keycloak that was lost. */
	@Test
	void aUserThatKeycloakNoLongerHasCountsAsDeleted() {
		var browser = loggedIn(unique("anna"));
		keycloak.deleteStatus = 404;

		assertThat(delete(browser).statusCode()).isEqualTo(204);

		assertThat(count("account")).isZero();
		assertThat(marked()).isEmpty();
	}

	@Test
	void afterAFailedCommitNothingIsDeletedAndItCanBeTriedAgain() {
		var browser = loggedIn(unique("anna"));
		create(browser, "Kept");
		failingCommit(() -> {
			assertThat(delete(browser).statusCode()).isGreaterThanOrEqualTo(500);

			assertThat(keycloak.deleted).isEmpty();
			assertThat(marked()).isEmpty();
			assertThat(titles(browser)).containsExactly("Kept");
			assertThat(count("account")).isOne();
		});
		assertThat(delete(browser).statusCode()).isEqualTo(204);
		assertThat(count("account")).isZero();
		assertThat(count("quiz")).isZero();
	}

	private void failingCommit(Runnable meanwhile) {
		jdbc.sql("""
				CREATE FUNCTION refuse_at_commit() RETURNS trigger LANGUAGE plpgsql
				AS $$ BEGIN RAISE EXCEPTION 'no commit'; END $$""").update();
		try {
			jdbc.sql("""
					CREATE CONSTRAINT TRIGGER refuse_at_commit AFTER DELETE ON account
					DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse_at_commit()""").update();
			meanwhile.run();
		}
		finally {
			jdbc.sql("DROP FUNCTION refuse_at_commit CASCADE").update();
		}
	}

	/** Another session changes and adds quizzes while Keycloak is being asked. */
	@Test
	void whatAnotherSessionWritesMeanwhileIsRefused() {
		var anna = unique("anna");
		var here = loggedIn(anna);
		var elsewhere = loggedIn(anna);
		var quiz = create(elsewhere, "Old");
		elsewhere.get("/api/account");

		var meanwhile = new ArrayList<HttpResponse<String>>();
		keycloak.whileDeleting = () -> {
			meanwhile.add(rename(elsewhere, quiz.id(), 2, "New"));
			meanwhile.add(elsewhere.change("POST", "/api/quizzes", "{\"title\":\"More\"}"));
		};

		assertThat(delete(here).statusCode()).isEqualTo(204);

		assertThat(meanwhile).hasSize(2)
				.allSatisfy(response -> assertProblem(response, 401, "Unauthorized", "login_required"));
		assertThat(count("quiz")).isZero();
	}

	/** While the deletion holds the account, a write does not wait for it. */
	@Test
	void aWriteIsRefusedAtOnceWhileTheAccountIsBeingDeleted() throws Exception {
		var browser = loggedIn(unique("anna"));
		var quiz = create(browser, "Old");
		try (var connection = database.getConnection(); var statement = connection.createStatement()) {
			connection.setAutoCommit(false);
			// What deleting does first.
			statement.execute("SELECT id FROM account FOR UPDATE");

			assertProblem(rename(browser, quiz.id(), 2, "New"), 503, "Service Unavailable", "login_unavailable");

			connection.rollback();
		}
		json(rename(browser, quiz.id(), 2, "New"), 200);
	}

	/** A change that was under way goes with the account: the deletion waits for it. */
	@Test
	void theDeletionWaitsForAWriteThatIsUnderWay() throws Exception {
		var anna = unique("anna");
		var here = loggedIn(anna);
		here.get("/api/account");

		try (var threads = Executors.newSingleThreadExecutor()) {
			Future<HttpResponse<String>> deletion;
			try (var connection = database.getConnection();
					var statement = connection.createStatement()) {
				connection.setAutoCommit(false);
				// What creating a quiz does.
				statement.execute("SELECT id FROM account FOR KEY SHARE");
				statement.execute("""
						INSERT INTO quiz (id, title, timing, version, updated_at, owner_id)
						SELECT gen_random_uuid(), 'Under way', 'speed', 1, now(), id FROM account""");
				deletion = threads.submit(() -> delete(here));
				awaitWaiting(1);
				connection.commit();
			}
			assertThat(deletion.get(10, TimeUnit.SECONDS).statusCode()).isEqualTo(204);
		}
		assertThat(count("quiz")).isZero();
		assertThat(count("account")).isZero();
	}

	/**
	 * More deletions than there are connections of the database wait for Keycloak at once. They do so
	 * without one, and others are served.
	 */
	@Test
	void manyDeletionsAtOnceLeaveTheDatabaseToOthers() throws Exception {
		var sessions = IntStream.range(0, 16).mapToObj(i -> loggedIn(unique("user" + i))).toList();
		sessions.forEach(session -> session.get("/api/account"));
		var bo = loggedIn(unique("bo"));
		create(bo, "Bo's");
		var arrived = new CountDownLatch(16);
		var release = new CountDownLatch(1);
		keycloak.whileDeleting = () -> {
			arrived.countDown();
			await(release);
		};

		try (var threads = Executors.newCachedThreadPool()) {
			var responses = sessions.stream()
					.map(session -> CompletableFuture.supplyAsync(() -> delete(session), threads))
					.toList();
			assertThat(arrived.await(3, TimeUnit.SECONDS)).isTrue();

			assertThat(titles(bo)).containsExactly("Bo's");

			release.countDown();
			assertThat(responses).allSatisfy(response -> assertThat(
					response.orTimeout(15, TimeUnit.SECONDS).join().statusCode()).isEqualTo(204));
		}
		assertThat(count("account")).isOne();
		assertThat(marked()).isEmpty();
	}

	/** Keycloak had logged the user in before the deletion; the return arrives during it. */
	@Test
	void aLoginThatArrivesMeanwhileDoesNotMakeANewAccount() {
		var anna = unique("anna");
		var here = loggedIn(anna);
		var late = browser();
		var callback = late.callback(late.startLogin(), anna);

		var meanwhile = new AtomicReference<HttpResponse<String>>();
		keycloak.whileDeleting = () -> meanwhile.set(late.returnWith(callback));

		assertThat(delete(here).statusCode()).isEqualTo(204);

		assertThat(meanwhile.get().headers().firstValue("location")).hasValue("/?login=failed");
		assertThat(count("account")).isZero();
		assertThat(late.get("/api/account").body()).isEqualTo("{\"lapsed\":true}");
	}

	@Test
	void aGameThatTheUserHostsGoesOn() {
		var host = loggedIn(unique("host"));
		var quiz = create(host, "Played");
		var game = json(startGame(host, quiz.id()), 201);
		String pin = game.path("pin").asString();

		assertThat(delete(host).statusCode()).isEqualTo(204);

		assertThat(browser().send("POST", "/api/games/" + pin + "/players",
				"{\"joinId\":\"%s\",\"nickname\":\"Bo\"}".formatted(UUID.randomUUID())).statusCode()).isEqualTo(201);
		assertThat(browser().send("POST", "/api/games/" + pin + "/advance", "{\"state\":\"LOBBY\",\"questionNumber\":0}",
				"Game-Token", game.path("token").asString()).statusCode()).isEqualTo(204);
	}

	private static void await(CountDownLatch latch) {
		try {
			latch.await(10, TimeUnit.SECONDS);
		}
		catch (InterruptedException interrupted) {
			throw new IllegalStateException(interrupted);
		}
	}
}
