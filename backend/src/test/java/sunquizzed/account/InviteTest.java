package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import sunquizzed.account.Browser.User;

/** Asking for an invite, and the administrator's invites (ADR 0025). */
@ExtendWith(OutputCaptureExtension.class)
class InviteTest extends InviteTestBase {

	@Autowired
	private Invites service;

	@BeforeEach
	void approval() {
		jdbc.sql("INSERT INTO registration (https, mode) VALUES (false, 'approval')").update();
	}

	@Test
	void aRequestIsOneRowForAnAddressWhateverItsCase() {
		var admin = administrator();
		String address = newAddress();
		done(ask(browser(), address, "  Anna@Example.com "));
		String first = invites(admin).get(0).path("requestedAt").asString();
		pass(Duration.ofMinutes(1));

		done(ask(browser(), address, "anna@example.COM"));

		var listed = invites(admin);
		assertThat(listed).hasSize(1);
		assertThat(listed.get(0).propertyNames()).containsExactlyInAnyOrder("id", "email", "requestedAt");
		assertThat(listed.get(0).path("email").asString()).isEqualTo("Anna@Example.com");
		assertThat(Instant.parse(listed.get(0).path("requestedAt").asString()))
				.isEqualTo(Instant.parse(first).plus(Duration.ofMinutes(1)));
		assertThat(body(admin.get("/api/admin/overview")).path("requests").asInt()).isEqualTo(1);
	}

	/** Also the headers, but for the time of the answer. */
	@Test
	void theAnswerTellsNothingAboutTheAddress() {
		var admin = administrator();
		done(ask(browser(), newAddress(), "requested@example.com"));
		make(admin, "invited@example.com");
		var approved = browser();
		done(ask(approved, newAddress(), "approved@example.com"));
		String id = invites(admin).stream()
				.filter(invite -> invite.path("email").asString().equals("approved@example.com"))
				.findFirst()
				.orElseThrow()
				.path("id")
				.asString();
		made(admin.change("POST", "/api/admin/invites/" + id + "/link", null));
		var account = browser();
		open(account, make(admin, "member@example.com").token());
		assertThat(loginOf(account, User.of("member"))).isEqualTo("/");

		var answers = new ArrayList<String>();
		for (String email : new String[] { "unknown@example.com", "requested@example.com", "invited@example.com",
				"approved@example.com", "member@example.com" }) {
			answers.add(whole(ask(browser(), newAddress(), email)));
		}

		assertThat(answers).hasSize(5).containsOnly(answers.get(0));
		assertThat(answers.get(0)).startsWith("204");
		// The administrator's invite did not become a request.
		assertThat(invites(admin).stream()
				.filter(invite -> invite.path("email").asString().equals("invited@example.com"))
				.map(invite -> invite.has("requestedAt"))).containsExactly(false);
	}

	private static String whole(HttpResponse<String> response) {
		var headers = new java.util.TreeMap<>(response.headers().map());
		headers.remove("date");
		// Each browser gets a token of its own against forged requests.
		return (response.statusCode() + " " + headers + " " + response.body())
				.replaceAll("XSRF-TOKEN=[0-9a-f-]+", "XSRF-TOKEN=*");
	}

	@Test
	void onlyApprovalTakesRequests() {
		var admin = administrator();
		for (String mode : List.of("open", "closed")) {
			choose(admin, mode);
			assertProblem(ask(browser(), newAddress(), "anna@example.com"), 403, "Forbidden", "registration_closed");
		}
		assertThat(rows()).isZero();
	}

	@Test
	void whatIsNoAddressIsRefused() {
		var browser = browser();
		String address = newAddress();
		for (String email : new String[] { "anna", "anna@example", "@example.com", "anna@@example.com",
				"an na@example.com", "anna@-example.com", "anna@example..com", "åsa@example.com",
				"anna@example.com\\nx", "anna@example.com\\u0000" }) {
			var response = ask(browser, address, email);
			assertThat(response.statusCode()).as(email).isEqualTo(400);
			assertThat(response.body()).as(email).contains("\"pointer\":\"/email\",\"code\":\"invalid\"");
		}
		for (String body : new String[] { "{}", "{\"email\":null}", "{\"email\":\"  \"}" }) {
			var response = browser.send("POST", "/api/invite-requests", body);
			assertThat(response.body()).as(body).contains("\"pointer\":\"/email\",\"code\":\"required\"");
		}
		String longest = "a".repeat(242) + "@example.com";
		assertThat(ask(browser, address, "a" + longest).body()).contains("too_long", "254");
		// Those that are refused are not counted.
		done(ask(browser, address, " " + longest + " "));
		assertThat(rows()).isOne();
	}

	@Test
	void theEleventhFromAnAddressInADayIsRefused() {
		var browser = browser();
		String address = newAddress();
		for (int i = 0; i < 10; i++) {
			done(ask(browser, address, "n" + i + "@example.com"));
		}

		assertProblem(ask(browser, address, "n10@example.com"), 429, "Too Many Requests", "too_many_attempts");
		// Known or not.
		assertProblem(ask(browser, address, "n0@example.com"), 429, "Too Many Requests", "too_many_attempts");
		done(ask(browser, newAddress(), "other@example.com"));
		pass(Duration.ofHours(24).minusSeconds(1));
		assertProblem(ask(browser, address, "n10@example.com"), 429, "Too Many Requests", "too_many_attempts");
		pass(Duration.ofSeconds(1));
		done(ask(browser, address, "n10@example.com"));
		assertThat(rows()).isEqualTo(12);
	}

	@Test
	void thereAreAtMostAHundredAlsoAtTheSameMoment() {
		var admin = administrator();
		insertRequests(90);

		List<Integer> answers;
		try (var threads = Executors.newFixedThreadPool(30)) {
			var sent = IntStream.range(0, 30)
					.mapToObj(i -> CompletableFuture.supplyAsync(
							() -> ask(browser(), newAddress(), "new-" + i + "@example.com").statusCode(), threads))
					.toList();
			answers = sent.stream().map(CompletableFuture::join).toList();
		}

		assertThat(rows()).isEqualTo(100);
		assertThat(answers.stream().filter(status -> status == 204)).hasSize(10);
		assertThat(answers.stream().filter(status -> status == 403)).hasSize(20);
		assertProblem(ask(browser(), newAddress(), "waits-0@example.com"), 403, "Forbidden", "registration_closed");
		// Approved ones still count.
		String id = invites(admin).get(0).path("id").asString();
		made(admin.change("POST", "/api/admin/invites/" + id + "/link", null));
		assertProblem(ask(browser(), newAddress(), "more@example.com"), 403, "Forbidden", "registration_closed");
		// Those that the administrator makes are not held back, and do not count.
		make(admin, "friend@example.com");
		done(admin.change("POST", "/api/admin/invites/remove", "{\"ids\":[\"%s\"]}".formatted(id)));
		done(ask(browser(), newAddress(), "more@example.com"));
		// One that has run out makes room.
		assertProblem(ask(browser(), newAddress(), "late@example.com"), 403, "Forbidden", "registration_closed");
		String other = invites(admin).get(0).path("id").asString();
		made(admin.change("POST", "/api/admin/invites/" + other + "/link", null));
		pass(Duration.ofDays(14));
		done(ask(browser(), newAddress(), "late@example.com"));
	}

	@Test
	void theAdministratorApprovesReplacesAndRemoves() {
		var admin = administrator();
		done(ask(browser(), newAddress(), "first@example.com"));
		pass(Duration.ofMinutes(1));
		done(ask(browser(), newAddress(), "second@example.com"));
		var later = make(admin, "later@example.com");
		pass(Duration.ofMinutes(1));
		var plain = make(admin, null);

		var listed = invites(admin);

		assertThat(listed.stream().map(invite -> invite.path("email").asString("")))
				.containsExactly("first@example.com", "second@example.com", "later@example.com", "");
		assertThat(listed.get(2).propertyNames()).containsExactlyInAnyOrder("id", "email", "expiresAt");
		assertThat(listed.get(3).propertyNames()).containsExactlyInAnyOrder("id", "expiresAt");

		String first = listed.get(0).path("id").asString();
		var response = admin.change("POST", "/api/admin/invites/" + first + "/link", null);
		assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
		var approved = made(response);
		assertThat(approved.id()).isEqualTo(first);
		assertThat(Quizzes.json(response, 200).path("expiresAt").asString())
				.isEqualTo(clock.instant().plus(Duration.ofDays(14)).toString());
		assertThat(open(browser(), approved.token()).statusCode()).isEqualTo(200);
		assertThat(body(admin.get("/api/admin/overview")).path("requests").asInt()).isEqualTo(1);

		var again = made(admin.change("POST", "/api/admin/invites/" + first + "/link", null));
		assertProblem(open(browser(), approved.token()), 404, "Not Found", "invite_not_found");
		assertThat(open(browser(), again.token()).statusCode()).isEqualTo(200);

		done(admin.change("POST", "/api/admin/invites/remove", "{\"ids\":[\"%s\",\"%s\",\"%s\",\"x\"]}"
				.formatted(later.id(), plain.id(), UUID.randomUUID())));
		assertThat(invites(admin)).hasSize(2);
		assertProblem(open(browser(), later.token()), 404, "Not Found", "invite_not_found");
		assertProblem(admin.change("POST", "/api/admin/invites/" + later.id() + "/link", null), 404, "Not Found",
				"invite_not_found");
		assertProblem(admin.change("POST", "/api/admin/invites/x/link", null), 404, "Not Found", "invite_not_found");
	}

	@Test
	void anAddressHasOneRow() throws Exception {
		var admin = administrator();
		done(ask(browser(), newAddress(), "anna@example.com"));

		assertProblem(admin.change("POST", "/api/admin/invites", "{\"email\":\"ANNA@example.com\"}"), 409,
				"Conflict", "invite_exists");

		var other = administrator();
		try (var threads = Executors.newFixedThreadPool(2)) {
			for (int round = 0; round < 10; round++) {
				String body = "{\"email\":\"round-%d@example.com\"}".formatted(round);
				var a = CompletableFuture.supplyAsync(
						() -> admin.change("POST", "/api/admin/invites", body).statusCode(), threads);
				var b = CompletableFuture.supplyAsync(
						() -> other.change("POST", "/api/admin/invites", body).statusCode(), threads);
				assertThat(List.of(a.get(), b.get())).containsExactlyInAnyOrder(201, 409);
			}
		}
		assertThat(rows()).isEqualTo(11);
	}

	@Test
	void whatIsRemovedIsOneToAHundredIds() {
		var admin = administrator();
		var many = String.join(",", IntStream.range(0, 101).mapToObj(i -> "\"" + i + "\"").toList());
		for (String body : new String[] { "{}", "{\"ids\":[]}", "{\"ids\":[null]}", "{\"ids\":[\"\"]}",
				"{\"ids\":[" + many + "]}" }) {
			assertThat(admin.change("POST", "/api/admin/invites/remove", body).statusCode()).as(body).isEqualTo(400);
		}
		assertThat(admin.change("POST", "/api/admin/invites", "{\"email\":\"x\"}").body()).contains("invalid");
		assertThat(browser().send("POST", "/api/invite", "{}").body()).contains("/token", "required");
		assertProblem(open(browser(), "x".repeat(5000)), 404, "Not Found", "invite_not_found");
	}

	/** The administrator logs in anew after each wait: the session lasts 12 hours. */
	@Test
	void anInviteThatHasRunOutIsGone() {
		var invite = make(administrator(), "anna@example.com");
		pass(Duration.ofDays(14).minusSeconds(1));
		assertThat(open(browser(), invite.token()).statusCode()).isEqualTo(200);
		assertThat(invites(administrator())).hasSize(1);
		pass(Duration.ofSeconds(1));
		var admin = administrator();

		assertProblem(open(browser(), invite.token()), 404, "Not Found", "invite_not_found");
		assertThat(invites(admin)).isEmpty();
		assertProblem(admin.change("POST", "/api/admin/invites/" + invite.id() + "/link", null), 404, "Not Found",
				"invite_not_found");
		assertThat(rows()).isOne();
		service.forgetExpired();
		assertThat(rows()).isZero();
		// The address is free again, also before the hourly deletion.
		make(admin, "bo@example.com");
		pass(Duration.ofDays(14));
		make(administrator(), "bo@example.com");
		assertThat(rows()).isOne();
	}

	@Test
	void theDatabaseHoldsOnlyTheHashOfTheToken() throws Exception {
		var invite = make(administrator(), "anna@example.com");

		assertThat(jdbc.sql("SELECT invite::text FROM invite").query(String.class).single())
				.doesNotContain(invite.token())
				.contains(HexFormat.of()
						.formatHex(MessageDigest.getInstance("SHA-256")
								.digest(invite.token().getBytes(StandardCharsets.US_ASCII))));
	}

	@Test
	void theLogNamesNeitherTheAddressNorTheToken(CapturedOutput output) {
		var admin = administrator();
		var visitor = browser();
		done(ask(visitor, newAddress(), "secret-asker@example.com"));
		String id = invites(admin).get(0).path("id").asString();
		var approved = made(admin.change("POST", "/api/admin/invites/" + id + "/link", null));
		var made = make(admin, "secret-friend@example.com");
		assertThat(admin.change("POST", "/api/admin/invites", "{\"email\":\"secret-friend@example.com\"}")
				.statusCode()).isEqualTo(409);
		open(visitor, approved.token());
		assertThat(loginOf(visitor, User.of("asker"))).isEqualTo("/");
		done(admin.change("POST", "/api/admin/invites/remove", "{\"ids\":[\"%s\"]}".formatted(made.id())));
		// What cannot be read must not be echoed either.
		visitor.change("POST", "/api/invite-requests", "{\"email\":\"secret-broken@example.com\",");
		visitor.change("POST", "/api/invite-requests", "{\"email\":[\"secret-list@example.com\"]}");
		visitor.change("POST", "/api/invite", "{\"token\":\"" + made.token() + "\"");
		visitor.change("POST", "/api/invite", "{\"token\":{\"" + made.token() + "\":1}}");
		open(visitor, made.token());

		assertThat(output.getAll())
				.contains("The administrator made the invite " + made.id(),
						"The administrator removed the invites [" + made.id() + "]", id)
				.doesNotContain("secret-", approved.token(), made.token());
	}
}
