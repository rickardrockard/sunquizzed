package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Player.tryJoin;
import static sunquizzed.account.Quizzes.create;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.time.Duration;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import sunquizzed.game.LiveClient;
import tools.jackson.databind.JsonNode;

/** How accounts are in live games. */
class GameAccountTest extends AccountTest {

	private Browser loggedIn(Browser.User user) {
		var browser = browser();
		var response = browser.returnWith(browser.callback(browser.startLogin(), user));
		assertThat(response.headers().firstValue("location")).hasValue("/");
		return browser;
	}

	private Browser loggedIn(String name) {
		return loggedIn(Browser.User.of(name + "-" + UUID.randomUUID()));
	}

	private static JsonNode games(Browser browser) {
		return json(browser.get("/api/games"), 200).path("games");
	}

	private long players(Browser.User user) {
		return jdbc.sql("SELECT count(*) FROM account WHERE subject = ? AND nickname IS NOT NULL")
				.param(user.subject())
				.query(Long.class)
				.single();
	}

	@Test
	void theHostGoesOnFromAnotherBrowserWithoutThePin() {
		var user = Browser.User.of("anna-" + UUID.randomUUID());
		var first = loggedIn(user);
		var game = host(first, create(first, "Capitals").id());
		join(browser(), game, "Bo");

		var second = loggedIn(user);
		JsonNode found = games(second);

		assertThat(found).hasSize(1);
		assertThat(found.get(0).path("pin").asString()).isEqualTo(game.pin());
		assertThat(found.get(0).path("role").asString()).isEqualTo("host");
		assertThat(found.get(0).path("quizTitle").asString()).isEqualTo("Capitals");
		new Player.Hosted(second, game.pin(), found.get(0).path("token").asString()).advance("LOBBY", 0);

		assertThat(games(loggedIn("someone-else"))).isEmpty();
		assertProblem(browser().get("/api/games"), 401, "Unauthorized", "login_required");
		pass(Duration.ofHours(12));
		assertProblem(second.get("/api/games"), 401, "Unauthorized", "login_required");
	}

	@Test
	void asAccountWithoutASessionNeverGivesAGuestsPlace() throws Exception {
		var owner = loggedIn("owner");
		var game = host(owner, create(owner, "Q").id());
		var guest = browser();
		var joinId = UUID.randomUUID();

		assertProblem(tryJoin(guest, game, joinId, "Bo", true), 401, "Unauthorized", "login_required");
		var lapsed = loggedIn("bo");
		// With the host connected, or the game would go as the clock moves on.
		try (var host = LiveClient.subscribed(port(), game.token())) {
			pass(Duration.ofHours(12));
			assertProblem(tryJoin(lapsed, game, joinId, "Bo", true), 401, "Unauthorized", "login_required");

			// Nothing took the nickname.
			json(tryJoin(guest, game, UUID.randomUUID(), "Bo", false), 201);
		}
	}

	@Test
	void aGuestJoinAndThenALoginGiveOnePlaceAndTheNicknameIsRemembered() {
		var owner = loggedIn("owner");
		var game = host(owner, create(owner, "Q").id());
		var user = Browser.User.of("bo-" + UUID.randomUUID());
		var joinId = UUID.randomUUID();
		var phone = browser();
		String guest = json(tryJoin(phone, game, joinId, "Bosse", false), 201).path("token").asString();
		assertThat(players(user)).isZero();

		phone = loggedIn(user);
		String account = json(tryJoin(phone, game, joinId, "Bosse", true), 201).path("token").asString();

		assertThat(account).isEqualTo(guest);
		assertThat(json(phone.get("/api/account"), 200).path("nickname").asString()).isEqualTo("Bosse");
		var tablet = loggedIn(user);
		assertThat(json(tryJoin(tablet, game, UUID.randomUUID(), "Another", true), 201).path("token").asString())
				.isEqualTo(guest);
		assertThat(json(tablet.get("/api/account"), 200).path("nickname").asString()).isEqualTo("Bosse");
		assertThat(games(tablet).get(0).path("role").asString()).isEqualTo("player");

		var next = host(owner, create(owner, "Next").id());
		join(tablet, next, "B");
		assertThat(json(phone.get("/api/account"), 200).path("nickname").asString()).isEqualTo("B");
	}

	/** The player is in the game by then, so a refusal would only hide the token. */
	@Test
	void aNicknameThatCannotBeRememberedDoesNotRefuseTheJoin() {
		var owner = loggedIn("owner");
		var game = host(owner, create(owner, "Q").id());
		var user = Browser.User.of("bo-" + UUID.randomUUID());
		var bo = loggedIn(user);
		// Only new and changed rows are checked, so the accounts that have a nickname stay as they are.
		jdbc.sql("ALTER TABLE account ADD CONSTRAINT no_nickname CHECK (nickname IS NULL) NOT VALID").update();
		try {
			json(tryJoin(bo, game, UUID.randomUUID(), "Bo", true), 201);
		}
		finally {
			jdbc.sql("ALTER TABLE account DROP CONSTRAINT no_nickname").update();
		}
		assertThat(players(user)).isZero();
		assertThat(games(bo)).hasSize(1);
	}

	@Test
	void asAccountIsABoolean() {
		var owner = loggedIn("owner");
		var game = host(owner, create(owner, "Q").id());

		assertProblem(browser().change("POST", "/api/games/" + game.pin() + "/players",
				"{\"joinId\":\"%s\",\"nickname\":\"Bo\",\"asAccount\":\"yes\"}".formatted(UUID.randomUUID())), 400,
				"Bad Request", "malformed_request");
	}
}
