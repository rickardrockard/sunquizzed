package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.answer;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.create;

import java.time.Duration;
import java.util.UUID;
import java.util.function.BooleanSupplier;

import org.junit.jupiter.api.Test;

/** What deleting an account leaves in the saved copy of a running game (ADR 0021). */
class SavedGameDeletionTest extends AccountTest {

	private Browser loggedIn(Browser.User user) {
		var browser = browser();
		browser.returnWith(browser.callback(browser.startLogin(), user));
		return browser;
	}

	private UUID id(Browser.User user) {
		return jdbc.sql("SELECT id FROM account WHERE subject = ?").param(user.subject()).query(UUID.class).single();
	}

	private String saved(String pin) {
		return jdbc.sql("SELECT progress::text FROM saved_game WHERE progress->>'pin' = ?")
				.param(pin)
				.query(String.class)
				.optional()
				.orElse("");
	}

	private static void await(BooleanSupplier done) {
		long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
		while (!done.getAsBoolean()) {
			assertThat(System.nanoTime()).isLessThan(deadline);
			Thread.onSpinWait();
		}
	}

	/** At the answer of the deletion, so that a backend that stops right after has kept nothing. */
	@Test
	void aDeletedAccountIsGoneFromTheSavedGamesAtOnceAndStaysGone() {
		var owner = Browser.User.of("owner-" + UUID.randomUUID());
		var player = Browser.User.of("anna-" + UUID.randomUUID());
		var ownerBrowser = loggedIn(owner);
		var playerBrowser = loggedIn(player);
		var game = host(ownerBrowser, create(ownerBrowser, "Capitals").id());
		String token = join(playerBrowser, game, "Smeknamnet");
		join(browser(), game, "Bo");
		game.advance("LOBBY", 0);
		answer(playerBrowser, game, token, 1, "a");
		game.advance("QUESTION_OPEN", 1);
		UUID playerId = id(player);
		UUID ownerId = id(owner);
		await(() -> saved(game.pin()).contains("\"QUESTION_CLOSED\""));
		assertThat(saved(game.pin())).contains(playerId.toString(), ownerId.toString(), "Smeknamnet", "\"k1\": [");

		assertThat(playerBrowser.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);

		assertThat(saved(game.pin())).contains(ownerId.toString(), "Bo")
				.doesNotContain(playerId.toString(), "Smeknamnet", "\"k1\": [");
		// The running game still has the account, and leaves it out when it is saved again.
		game.advance("QUESTION_CLOSED", 1);
		await(() -> saved(game.pin()).contains("\"FINISHED\""));
		assertThat(saved(game.pin())).doesNotContain(playerId.toString(), "Smeknamnet", "\"k1\": [");

		assertThat(ownerBrowser.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);

		assertThat(saved(game.pin())).contains("Bo").doesNotContain(ownerId.toString());
	}
}
