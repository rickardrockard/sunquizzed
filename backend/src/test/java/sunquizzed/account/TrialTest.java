package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.create;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import sunquizzed.game.LiveClient;
import tools.jackson.databind.JsonNode;

/** "Trying a quiz" in {@code docs/contracts/studio.md}, as a browser sees it. */
class TrialTest extends AccountTest {

	private Browser loggedIn(String username) {
		var browser = browser();
		browser.logIn(username);
		browser.get("/api/account");
		return browser;
	}

	private static JsonNode tried(Browser browser, String quizId) {
		return json(browser.change("POST", "/api/games", "{\"quizId\":\"%s\",\"trial\":true}".formatted(quizId)),
				201);
	}

	private static String name() {
		return "a" + UUID.randomUUID().toString().substring(0, 8);
	}

	@Test
	void theHostHasJoinedAlreadyAndBothAreToldThatItIsATrial() throws Exception {
		String username = name() + "-with-a-name-longer-than-a-nickname";
		var browser = loggedIn(username);
		JsonNode trial = tried(browser, create(browser, "Capitals").id());

		try (var host = LiveClient.subscribed(port(), trial.path("token").asString());
				var player = LiveClient.subscribed(port(), trial.path("playerToken").asString())) {
			JsonNode hosted = host.state();
			assertThat(hosted.path("trial").asBoolean()).isTrue();
			assertThat(hosted.path("playerCount").asInt()).isOne();
			assertThat(hosted.has("publicUrl")).isFalse();
			JsonNode played = player.state();
			assertThat(played.path("trial").asBoolean()).isTrue();
			assertThat(played.path("me").path("nickname").asString()).isEqualTo(username.substring(0, 20));
		}
	}

	@Test
	void thePlayerHasTheNicknameOfTheAccountIfThereIsOne() throws Exception {
		var browser = loggedIn(name());
		String quiz = create(browser, "Q").id();
		var game = Player.host(browser, quiz);
		Player.join(browser, game, "Nicke");

		JsonNode trial = tried(browser, quiz);

		try (var player = LiveClient.subscribed(port(), trial.path("playerToken").asString())) {
			assertThat(player.state().path("me").path("nickname").asString()).isEqualTo("Nicke");
		}
	}

	@Test
	void nobodyElseFindsItAndItIsNotListed() {
		var browser = loggedIn(name());
		JsonNode trial = tried(browser, create(browser, "Q").id());
		var game = new Player.Hosted(browser, trial.path("pin").asString(), trial.path("token").asString());

		HttpResponse<String> joined = Player.tryJoin(browser(), game, UUID.randomUUID(), "Bo", false);

		assertProblem(joined, 404, "Not Found", "game_not_found");
		assertThat(json(browser.get("/api/games"), 200).path("games")).isEmpty();
	}

	@Test
	void aPlayedTrialLeavesNoHistory() {
		var browser = loggedIn(name());
		JsonNode trial = tried(browser, create(browser, "Q").id());
		var game = new Player.Hosted(browser, trial.path("pin").asString(), trial.path("token").asString());

		game.advance("LOBBY", 0);
		Player.answer(browser, game, trial.path("playerToken").asString(), 1, "a");
		game.advance("QUESTION_CLOSED", 1);

		assertThat(json(browser.get("/api/results/hosted"), 200).path("games")).isEmpty();
		assertThat(json(browser.get("/api/results/played"), 200).path("games")).isEmpty();
	}

	@Test
	void aGuestCannotTryAQuiz() {
		var guest = browser();
		guest.get("/api/account");

		assertProblem(guest.change("POST", "/api/games",
				"{\"quizId\":\"%s\",\"trial\":true}".formatted(UUID.randomUUID())), 401, "Unauthorized",
				"login_required");
	}
}
