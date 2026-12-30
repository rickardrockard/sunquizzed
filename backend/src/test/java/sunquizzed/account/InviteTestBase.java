package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import tools.jackson.databind.JsonNode;

/** What the tests of invites do with them. */
abstract class InviteTestBase extends AdminTest {

	/** An invite that the administrator has made. */
	record Made(String id, String token) {
	}

	private static final AtomicInteger ADDRESSES = new AtomicInteger();

	/** A client address that no other test has used, as the limit is counted in memory. */
	static String newAddress() {
		int number = ADDRESSES.incrementAndGet();
		return "203.0." + number / 250 + "." + (number % 250 + 1);
	}

	static Made make(Browser administrator, String email) {
		var response = administrator.change("POST", "/api/admin/invites",
				email == null ? "{}" : "{\"email\":\"%s\"}".formatted(email));
		assertThat(response.statusCode()).as(response.body()).isEqualTo(201);
		return made(response);
	}

	static Made made(HttpResponse<String> response) {
		JsonNode body = Quizzes.json(response, response.statusCode());
		return new Made(body.path("id").asString(), body.path("token").asString());
	}

	static HttpResponse<String> open(Browser browser, String token) {
		return browser.change("POST", "/api/invite", "{\"token\":\"%s\"}".formatted(token));
	}

	/** Asks for an invite from a client address, as nginx would tell it. */
	static HttpResponse<String> ask(Browser browser, String address, String email) {
		return browser.send("POST", "/api/invite-requests", "{\"email\":\"%s\"}".formatted(email),
				"X-Forwarded-For", address);
	}

	static List<JsonNode> invites(Browser administrator) {
		return body(administrator.get("/api/admin/invites")).path("invites").valueStream().toList();
	}

	String emailOf(String subject) {
		return jdbc.sql("SELECT email FROM account WHERE subject = ?")
				.param(subject)
				.query((row, number) -> String.valueOf(row.getString(1)))
				.single();
	}

	int rows() {
		return jdbc.sql("SELECT count(*) FROM invite").query(Integer.class).single();
	}

	/** Requests that wait, made as fast as a test can. */
	void insertRequests(int count) {
		for (int i = 0; i < count; i++) {
			jdbc.sql("INSERT INTO invite (id, email, requested_at) VALUES (?, ?, now())")
					.params(UUID.randomUUID(), "waits-" + i + "@example.com")
					.update();
		}
	}
}
