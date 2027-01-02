package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.json;

import java.net.http.HttpResponse;
import java.util.UUID;

/** The requests of a live game that these tests make. */
final class Player {

	/** A running game, with the host's browser and token. */
	record Hosted(Browser browser, String pin, String token) {

		void advance(String state, int question) {
			done(browser.send("POST", "/api/games/" + pin + "/advance",
					"{\"state\":\"%s\",\"questionNumber\":%d}".formatted(state, question), "Game-Token", token,
					"X-XSRF-TOKEN", proof(browser)));
		}

		void leavePage(int question, int page) {
			done(browser.send("POST", "/api/games/" + pin + "/advance",
					"{\"state\":\"PAGE\",\"questionNumber\":%d,\"page\":%d}".formatted(question, page), "Game-Token",
					token, "X-XSRF-TOKEN", proof(browser)));
		}

		void finish() {
			done(browser.send("POST", "/api/games/" + pin + "/finish", null, "Game-Token", token, "X-XSRF-TOKEN",
					proof(browser)));
		}

		void remove(String playerId) {
			done(browser.send("DELETE", "/api/games/" + pin + "/players/" + playerId, null, "Game-Token", token,
					"X-XSRF-TOKEN", proof(browser)));
		}
	}

	private Player() {
	}

	private static String proof(Browser browser) {
		if (browser.cookie("XSRF-TOKEN") == null) {
			browser.get("/api/account");
		}
		return browser.cookie("XSRF-TOKEN");
	}

	private static void done(HttpResponse<String> response) {
		assertThat(response.statusCode()).as(response.body()).isEqualTo(204);
	}

	static Hosted host(Browser browser, String quizId) {
		var created = json(Quizzes.startGame(browser, quizId), 201);
		return new Hosted(browser, created.path("pin").asString(), created.path("token").asString());
	}

	static HttpResponse<String> tryJoin(Browser browser, Hosted game, UUID joinId, String nickname,
			boolean asAccount) {
		return browser.change("POST", "/api/games/" + game.pin() + "/players",
				"{\"joinId\":\"%s\",\"nickname\":\"%s\",\"asAccount\":%s}".formatted(joinId, nickname, asAccount));
	}

	/** Joins as the account if the browser is logged in, and returns the token. */
	static String join(Browser browser, Hosted game, String nickname) {
		boolean account = browser.cookie("sunquizzed-session") != null;
		return json(tryJoin(browser, game, UUID.randomUUID(), nickname, account), 201).path("token").asString();
	}

	static void answer(Browser browser, Hosted game, String token, int question, String option) {
		done(browser.send("POST", "/api/games/" + game.pin() + "/answers",
				"{\"questionNumber\":%d,\"answer\":{\"k1\":[\"%s\"]}}".formatted(question, option),
				"Game-Token", token, "X-XSRF-TOKEN", proof(browser)));
	}
}
