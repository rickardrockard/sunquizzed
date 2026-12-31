package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;

import sunquizzed.account.Browser.User;
import sunquizzed.media.Samples;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The administrator's users and data (ADR 0024). */
@ExtendWith(OutputCaptureExtension.class)
@TestPropertySource(properties = "sunquizzed.reading-time=0s")
class AdminUsersTest extends AdminTest {

	@DynamicPropertySource
	static void media(DynamicPropertyRegistry registry) throws Exception {
		Path folder = Files.createTempDirectory("admin-media");
		registry.add("MEDIA_PATH", folder::toString);
	}

	private JsonNode users(Browser admin) {
		return body(admin.get("/api/admin/users")).path("users");
	}

	private static String upload(Browser browser) {
		try {
			var response = java.net.http.HttpClient.newHttpClient()
					.send(withCookies(browser), HttpResponse.BodyHandlers.ofString());
			assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
			return JsonMapper.builder().build().readTree(response.body()).path("file").asString();
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
	}

	private static HttpRequest withCookies(Browser browser) {
		return browser.upload("/api/media?name=beach.jpg", HttpRequest.BodyPublishers.ofByteArray(Samples.photo()));
	}

	private String questionWithFile(Browser browser, String file) {
		String quiz = Quizzes.json(browser.change("POST", "/api/quizzes", "{\"title\":\"Beaches\"}"), 201)
				.path("id")
				.asString();
		Quizzes.json(browser.change("POST", "/api/quizzes/" + quiz + "/questions?version=1", """
				{"id":"%s","timeLimitSeconds":20,"readingTimeSeconds":0,
				 "maxPoints":1000,"design":{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"?"}]}],
				  [{"id":"m1","blocks":[{"id":"p1","block":"media","file":"%s"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"A"},
				    {"id":"b","block":"text","text":"B"}]}]],
				  "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"one","right":["a"]}]}}""".formatted(UUID.randomUUID(), file)), 201);
		return quiz;
	}

	@Test
	void theUsersWithThoseWithoutAnAccountFirstAndWhatEachHas() {
		var anna = browser();
		var annaUser = anna.logIn("anna1");
		var zoe = browser().logIn("zoe1");
		String file = upload(anna);
		String quiz = questionWithFile(anna, file);
		var admin = administrator();
		keycloak.register("subject-mia1", "mia1");
		// An account whose user Keycloak no longer has.
		keycloak.users.remove(zoe.subject());

		var users = users(admin);

		assertThat(users.valueStream().map(user -> user.path("id").asString()))
				.containsExactly("subject-mia1", annaUser.subject(), zoe.subject());
		var listed = users.get(1);
		assertThat(listed.propertyNames()).containsExactlyInAnyOrder("id", "username", "registeredAt", "account",
				"quizzes", "files", "bytes", "invitesLeft", "administrator");
		assertThat(listed.path("registeredAt").asString()).isEqualTo("2026-12-30T05:17:04Z");
		assertThat(listed.path("account").asBoolean()).isTrue();
		assertThat(listed.path("quizzes").asInt()).isEqualTo(1);
		assertThat(listed.path("files").asInt()).isEqualTo(1);
		assertThat(listed.path("bytes").asLong()).isPositive();
		assertThat(users.get(0).path("account").asBoolean()).isFalse();
		assertThat(users.get(2).propertyNames()).containsExactlyInAnyOrder("id", "account", "quizzes", "files",
				"bytes", "invitesLeft", "administrator");

		var one = body(admin.get("/api/admin/users/" + annaUser.subject()));
		assertThat(one.path("locked").asBoolean()).isFalse();
		assertThat(one.path("quizzes").get(0).path("id").asString()).isEqualTo(quiz);
		assertThat(one.path("quizzes").get(0).path("title").asString()).isEqualTo("Beaches");
		assertThat(one.path("quizzes").get(0).path("questions").asInt()).isEqualTo(1);
		assertThat(one.path("quizzes").get(0).path("updatedAt").asString()).isNotBlank();
		assertThat(one.path("files").get(0).path("file").asString()).isEqualTo(file);
		assertThat(one.path("files").get(0).path("inUse").asBoolean()).isTrue();
		// One without an account has nothing, not the quizzes without an owner.
		Quizzes.ownerless(jdbc, "From before");
		var without = body(admin.get("/api/admin/users/subject-mia1"));
		assertThat(without.path("quizzes")).isEmpty();
		assertThat(without.path("files")).isEmpty();
		assertThat(body(admin.get("/api/admin/users/" + zoe.subject())).has("username")).isFalse();

		var overview = body(admin.get("/api/admin/overview"));
		assertThat(overview.path("requests").asInt()).isZero();
		assertThat(overview.has("publicUrl")).isFalse();
		// Everyone's files, also those of earlier tests that are not yet removed.
		assertThat(overview.path("used").asLong())
				.isEqualTo(jdbc.sql("SELECT sum(bytes) FROM media").query(Long.class).single());
		assertThat(overview.path("max").asLong()).isEqualTo(100L << 30);
	}

	@Test
	void anUnknownUserIsNotFound() {
		var admin = administrator();
		for (String id : new String[] { "nobody", "a.b", "x".repeat(101) }) {
			assertProblem(admin.get("/api/admin/users/" + id), 404, "Not Found", "user_not_found");
			assertProblem(admin.change("POST", "/api/admin/users/" + id + "/password", null), 404, "Not Found",
					"user_not_found");
			assertProblem(admin.change("POST", "/api/admin/users/" + id + "/unlock", null), 404, "Not Found",
					"user_not_found");
			assertProblem(admin.change("DELETE", "/api/admin/users/" + id, null), 404, "Not Found",
					"user_not_found");
		}
	}

	@Test
	void aLockedUserIsUnlocked() {
		var admin = administrator();
		keycloak.register("bo3", "bo3");
		var bo = keycloak.users.get("bo3");
		keycloak.users.put("bo3", new FakeKeycloak.Stored("bo3", bo.created(), null, true));

		assertThat(body(admin.get("/api/admin/users/bo3")).path("locked").asBoolean()).isTrue();
		done(admin.change("POST", "/api/admin/users/bo3/unlock", null));
		assertThat(body(admin.get("/api/admin/users/bo3")).path("locked").asBoolean()).isFalse();
	}

	@Test
	void aResetPasswordEndsTheSessionsAtOnce(CapturedOutput output) {
		var anna = browser();
		var user = anna.logIn("anna4");
		var bo = browser();
		bo.logIn("bo4");
		var admin = administrator();
		keycloak.users.put(user.subject(),
				new FakeKeycloak.Stored("anna4", keycloak.now, null, true));

		var answer = body(admin.change("POST", "/api/admin/users/" + user.subject() + "/password", null));

		String password = answer.path("password").asString();
		assertThat(password).hasSize(16);
		var stored = keycloak.users.get(user.subject());
		assertThat(stored.password()).isEqualTo(password);
		assertThat(stored.locked()).isFalse();
		assertThat(keycloak.loggedOut).containsExactly(user.subject());
		assertProblem(anna.get("/api/quizzes"), 401, "Unauthorized", "login_required");
		assertThat(bo.get("/api/quizzes").statusCode()).isEqualTo(200);
		assertThat(output.getAll()).doesNotContain(password)
				.contains("The administrator: POST /api/admin/users/" + user.subject() + "/password gave 200");
		// The login with the new password lasts.
		assertThat(loginOf(anna, new User(user.subject(), "anna4", "session-new"))).isEqualTo("/");
		assertThat(anna.get("/api/quizzes").statusCode()).isEqualTo(200);
	}

	/** Its password was given to Keycloak before the reset, and its session comes after. */
	@Test
	void aLoginUnderWayDuringAResetIsOverToo() {
		var admin = administrator();
		var anna = browser();
		var user = anna.logIn("anna5");
		var late = browser();
		var reset = new ArrayList<Integer>();
		String callback = late.callback(late.startLogin(), user);
		keycloak.whileExchanging = () -> reset
				.add(admin.change("POST", "/api/admin/users/" + user.subject() + "/password", null).statusCode());

		late.returnWith(callback);
		keycloak.whileExchanging = () -> {
		};

		assertThat(reset).containsExactly(200);
		assertProblem(late.get("/api/quizzes"), 401, "Unauthorized", "login_required");
	}

	@Test
	void aDeletedUserIsGoneAtOnceWithAllThatItHad() {
		var anna = browser();
		var user = anna.logIn("anna6");
		upload(anna);
		Quizzes.create(anna, "Gone");
		var admin = administrator();

		done(admin.change("DELETE", "/api/admin/users/" + user.subject(), null));

		assertProblem(anna.get("/api/quizzes"), 401, "Unauthorized", "login_required");
		assertThat(hasAccount(user.subject())).isFalse();
		assertThat(jdbc.sql("SELECT count(*) FROM quiz").query(Integer.class).single()).isZero();
		assertThat(keycloak.deleted).containsExactly(user.subject());
		assertProblem(admin.change("DELETE", "/api/admin/users/" + user.subject(), null), 404, "Not Found",
				"user_not_found");
		// And one without an account.
		keycloak.register("bo6", "bo6");
		done(admin.change("DELETE", "/api/admin/users/bo6", null));
		assertThat(keycloak.deleted).contains("bo6");
	}

	@Test
	void withoutKeycloakWhatNeedsItIsUnavailableAndAnAccountCanStillBeDeleted() {
		var user = browser().logIn("anna7");
		var admin = administrator();
		keycloak.adminStatus = 500;

		for (String path : new String[] { "/api/admin/users", "/api/admin/users/" + user.subject() }) {
			assertProblem(admin.get(path), 503, "Service Unavailable", "login_unavailable");
		}
		assertProblem(admin.change("POST", "/api/admin/users/" + user.subject() + "/password", null), 503,
				"Service Unavailable", "login_unavailable");
		assertProblem(admin.change("DELETE", "/api/admin/users/nobody", null), 503, "Service Unavailable",
				"login_unavailable");
		var overview = body(admin.get("/api/admin/overview"));
		assertThat(overview.path("requests").asInt()).isZero();
		assertThat(overview.path("registration").asString()).isEqualTo("open");
		keycloak.deleteStatus = 500;
		done(admin.change("DELETE", "/api/admin/users/" + user.subject(), null));
		assertThat(hasAccount(user.subject())).isFalse();
	}

	@Test
	void everyPageOfUsersIsRead() {
		for (int i = 0; i < 1001; i++) {
			keycloak.register("u" + i, "u" + i);
		}

		assertThat(users(administrator())).hasSize(1001);
	}

	@Test
	void theAdministratorReadsAndDeletesAnyQuizAndFile(CapturedOutput output) {
		var anna = browser();
		anna.logIn("anna9");
		String file = upload(anna);
		String quiz = questionWithFile(anna, file);
		var admin = administrator();

		var read = body(admin.get("/api/admin/quizzes/" + quiz));
		assertThat(read).isEqualTo(body(anna.get("/api/quizzes/" + quiz)));
		assertProblem(admin.change("DELETE", "/api/admin/media/" + file, null), 409, "Conflict", "media_in_use");

		// A running game goes on.
		var game = Quizzes.json(Quizzes.startGame(anna, quiz), 201);
		done(admin.change("DELETE", "/api/admin/quizzes/" + quiz, null));
		assertProblem(admin.change("DELETE", "/api/admin/media/" + file, null), 409, "Conflict", "media_in_use");
		assertThat(browser().send("POST", "/api/games/" + game.path("pin").asString() + "/finish", null,
				"Game-Token", game.path("token").asString()).statusCode()).isEqualTo(204);

		assertProblem(admin.get("/api/admin/quizzes/" + quiz), 404, "Not Found", "quiz_not_found");
		assertProblem(admin.change("DELETE", "/api/admin/quizzes/" + quiz, null), 404, "Not Found",
				"quiz_not_found");
		assertProblem(admin.get("/api/admin/quizzes/1"), 400, "Bad Request", "malformed_request");
		assertThat(output.getAll())
				.contains("The administrator: GET /api/admin/quizzes/" + quiz + " gave 200")
				.contains("The administrator: DELETE /api/admin/quizzes/" + quiz + " gave 204");

		// An unused file, and then one that is not there.
		String other = upload(anna);
		done(admin.change("DELETE", "/api/admin/media/" + other, null));
		done(admin.change("DELETE", "/api/admin/media/" + other, null));
		done(admin.change("DELETE", "/api/admin/media/none", null));
		assertThat(body(anna.get("/api/media")).path("files").valueStream()
				.map(left -> left.path("file").asString())).doesNotContain(other);
	}

	@Test
	void theAdministratorRenamesAndHidesAnyType() {
		var anna = browser();
		var user = anna.logIn("maker10");
		var made = Quizzes.json(anna.change("POST", "/api/question-types", """
				{"name":"Capital","design":{"rows":[[{"id":"a1","blocks":[{"id":"q","block":"text"},
				   {"id":"p1","block":"media"},{"id":"p2","block":"media"}]}],
				  [{"id":"a2","blocks":[{"id":"a","block":"text"},{"id":"b","block":"text"}]}]],
				 "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"many"}]}}"""), 201);
		String id = made.path("id").asString();
		var admin = administrator();

		var types = body(admin.get("/api/admin/question-types")).path("questionTypes");
		var own = types.valueStream().filter(type -> type.path("id").asString().equals(id)).findFirst().orElseThrow();
		assertThat(own.path("maker").asString()).isEqualTo(user.subject());
		assertThat(own.path("builtIn").asBoolean()).isFalse();
		assertThat(own.has("own")).isFalse();
		assertThat(types.valueStream().filter(type -> type.path("builtIn").asBoolean()))
				.hasSize(jdbc.sql("SELECT count(*) FROM question_type WHERE built_in").query(Integer.class).single())
				.allMatch(type -> !type.has("maker"));

		var changed = body(admin.change("PATCH", "/api/admin/question-types/" + id,
				"{\"name\":\"Cities\",\"hidden\":true}"));
		assertThat(changed.path("name").asString()).isEqualTo("Cities");
		assertThat(changed.path("hidden").asBoolean()).isTrue();

		assertThat(admin.change("PATCH", "/api/admin/question-types/" + id, "{}").body())
				.contains("validation_failed", "/name", "required");
		assertProblem(admin.change("PATCH", "/api/admin/question-types/" + UUID.randomUUID(), "{\"hidden\":true}"),
				404, "Not Found", "question_type_not_found");
	}

	@Test
	void theAdministratorDeletesAnyTypeButNoBuiltInOne() {
		var anna = browser();
		anna.logIn("maker12");
		String id = Quizzes.json(anna.change("POST", "/api/question-types", """
				{"name":"Short lived","design":{"rows":[[{"id":"a1","blocks":[{"id":"q","block":"text"}]}],
				  [{"id":"a2","blocks":[{"id":"a","block":"text"},{"id":"b","block":"text"},
				    {"id":"c","block":"text"},{"id":"d","block":"text"},{"id":"e","block":"text"},
				    {"id":"f","block":"text"}]}]],
				 "asks":[{"id":"k1","do":"click","blocks":["a","b","c","d","e","f"],"pick":"many"}]}}"""), 201)
				.path("id").asString();
		var admin = administrator();

		assertProblem(admin.change("DELETE", "/api/admin/question-types/d2f80b47-6a1c-4e95-8b73-1c9e4a7f5d62", null),
				404, "Not Found", "question_type_not_found");
		done(admin.change("DELETE", "/api/admin/question-types/" + id, null));
		// Gone already counts as done.
		done(admin.change("DELETE", "/api/admin/question-types/" + id, null));

		assertThat(jdbc.sql("SELECT count(*) FROM question_type WHERE id = ?::uuid").param(id)
				.query(Integer.class).single()).isZero();
		assertThat(jdbc.sql("SELECT count(*) FROM question_type WHERE id = 'd2f80b47-6a1c-4e95-8b73-1c9e4a7f5d62'")
				.query(Integer.class).single()).isEqualTo(1);
	}

	/** Its name is translated by the app, and making an equal type only shows it again. */
	@Test
	void aBuiltInTypeIsHiddenButNeverRenamed() {
		String pickOne = "d2f80b47-6a1c-4e95-8b73-1c9e4a7f5d62";
		var admin = administrator();
		var anna = browser();
		anna.logIn("maker11");
		try {
			var refused = admin.change("PATCH", "/api/admin/question-types/" + pickOne, "{\"name\":\"Mine\"}");
			assertThat(refused.statusCode()).isEqualTo(400);
			assertThat(refused.body()).contains("validation_failed", "/name", "invalid");
			assertThat(body(admin.change("PATCH", "/api/admin/question-types/" + pickOne, "{\"hidden\":true}"))
					.path("hidden").asBoolean()).isTrue();

			var again = Quizzes.json(anna.change("POST", "/api/question-types", """
					{"name":"Mine","design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text"}]}],
					  [{"id":"a2","blocks":[{"id":"b2","block":"text"},{"id":"b3","block":"text"},
					    {"id":"b4","block":"text"},{"id":"b5","block":"text"}]}]],
					 "asks":[{"id":"k1","do":"click","blocks":["b2","b3","b4","b5"],"pick":"one"}]}}"""), 200);

			assertThat(again.path("id").asString()).isEqualTo(pickOne);
			assertThat(again.path("name").asString()).isEqualTo("Pick the right answer");
			assertThat(again.path("own").asBoolean()).isFalse();
			assertThat(again.path("hidden").asBoolean()).isFalse();
		}
		finally {
			jdbc.sql("UPDATE question_type SET hidden = false WHERE built_in").update();
		}
	}
	/** Only the app's own service account is left out: anyone may choose such a name. */
	@Test
	void aUserNamedAsAServiceAccountIsAUser() {
		var admin = administrator();
		keycloak.register("own", "service-account-sunquizzed");
		keycloak.register("sly", "service-account-bo");

		assertThat(users(admin).valueStream().map(user -> user.path("username").asString()))
				.containsExactly("service-account-bo");
		assertThat(body(admin.get("/api/admin/users/sly")).path("username").asString())
				.isEqualTo("service-account-bo");
		assertProblem(admin.get("/api/admin/users/own"), 404, "Not Found", "user_not_found");
	}

}
