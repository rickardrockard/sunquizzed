package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** What the log and the metrics say of a game, and what they must never say. */
@Testcontainers
@ExtendWith(OutputCaptureExtension.class)
class LogsAndMetricsTest extends LiveTest {

	private static final String NICKNAME = "Smeknamnet-Xyzzy";
	private static final String TYPED = "Svaret-Plugh";

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@Autowired
	JdbcClient jdbc;

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	/** As nginx sends it on, without the Upgrade header that a proxy in front of it held back. */
	@Test
	void aProxyThatDoesNotPassOnTheUpgradeIsSaidOnce(CapturedOutput output) throws Exception {
		var client = java.net.http.HttpClient.newHttpClient();
		var asked = java.net.http.HttpRequest.newBuilder(
				java.net.URI.create("http://localhost:" + port() + "/api/live"));
		// Not the trusted proxy: nothing is said.
		client.send(asked.build(), java.net.http.HttpResponse.BodyHandlers.discarding());
		assertThat(output.getAll()).doesNotContain("without the upgrade to WebSocket");

		for (int i = 0; i < 3; i++) {
			var answered = client.send(asked.copy().header("X-From-Proxy", "1").build(),
					java.net.http.HttpResponse.BodyHandlers.discarding());
			assertThat(answered.statusCode()).isEqualTo(400);
		}

		assertThat(output.getAll().split("without the upgrade to WebSocket", -1)).hasSize(2);
	}

	@Test
	void aGameIsCountedAndLoggedWithoutItsSecrets(CapturedOutput output) throws Exception {
		assertThat(metric("sunquizzed_games_running")).isZero();
		OpenGame game = openGame();
		Joiner player = joined(game, NICKNAME);
		subscribed(game.host()).state();
		subscribed(player.token()).state();

		assertThat(metric("sunquizzed_games_running")).isEqualTo(1);
		assertThat(metric("sunquizzed_players")).isEqualTo(1);
		assertThat(metric("sunquizzed_connections")).isEqualTo(2);

		double unknown = metric("sunquizzed_errors_total{code=\"game_not_found\"}");
		double refused = metric("sunquizzed_errors_total{code=\"not_allowed\"}");
		assertThat(call("POST", "/api/games/" + game.pin() + "/finish", "no-such-" + player.token(), null)
				.statusCode()).isEqualTo(404);
		assertThat(call("POST", "/api/games/" + game.pin() + "/finish", player.token(), null).statusCode())
				.isEqualTo(403);
		var stranger = open();
		stranger.sendConnect("wrong-" + player.token());
		stranger.assertRefused("game_not_found");
		// Refusals of requests and of the WebSocket alike.
		await(() -> metric("sunquizzed_errors_total{code=\"game_not_found\"}") == unknown + 2);
		assertThat(metric("sunquizzed_errors_total{code=\"not_allowed\"}")).isEqualTo(refused + 1);

		// Refused answers and nicknames, and bodies that cannot be read.
		call("POST", "/api/games/" + game.pin() + "/players", null,
				"{\"joinId\":\"x\",\"nickname\":\"%s\"}".formatted(NICKNAME));
		join(game.pin(), java.util.UUID.randomUUID().toString(), NICKNAME);
		call("POST", "/api/games/" + game.pin() + "/answers", player.token(),
				"{\"questionNumber\":1,\"answer\":{\"text\":\"" + TYPED);
		call("POST", "/api/games/" + game.pin() + "/answers", player.token(),
				"{\"questionNumber\":\"%s\",\"answer\":{}}".formatted(TYPED));

		assertThat(call("POST", "/api/games/" + game.pin() + "/advance", game.host(),
				"{\"state\":\"LOBBY\",\"questionNumber\":0}").statusCode()).isEqualTo(204);
		call("POST", "/api/games/" + game.pin() + "/answers", player.token(),
				"{\"questionNumber\":1,\"answer\":{\"text\":\"%s\"}}".formatted(TYPED));
		call("POST", "/api/games/" + game.pin() + "/answers", player.token(),
				"{\"questionNumber\":1,\"answer\":{\"k1\":[\"a\"]}}");
		assertThat(call("POST", "/api/games/" + game.pin() + "/finish", game.host(), null).statusCode())
				.isEqualTo(204);
		await(() -> jdbc.sql("SELECT count(*) FROM game").query(Integer.class).single() == 1);
		assertThat(metric("sunquizzed_games_running")).isZero();
		assertThat(metric("sunquizzed_players")).isZero();

		assertThat(output.getAll()).containsPattern("Game [0-9a-f-]{36} started with 1 players")
				.containsPattern("Game [0-9a-f-]{36} finished at question 1 with 1 players");
		String metrics = get("/actuator/prometheus").body();
		for (String secret : List.of(NICKNAME, TYPED, game.host(), player.token(), player.joinId(),
				postgres.getPassword() + "@", "generated security password")) {
			assertThat(output.getAll()).doesNotContain(secret);
			assertThat(metrics).doesNotContain(secret);
		}
		// A PIN may stand alone, but the application writes none.
		assertThat(output.getAll()).doesNotContainPattern("\\b" + game.pin() + "\\b");
	}

	@Test
	void aGameThatItsHostLeavesIsLoggedAsEnded(CapturedOutput output) throws Exception {
		OpenGame game = openGame();
		joined(game, NICKNAME);
		call("POST", "/api/games/" + game.pin() + "/advance", game.host(),
				"{\"state\":\"LOBBY\",\"questionNumber\":0}");

		clock.advance(GameService.HOST_ABSENCE);

		await(() -> output.getAll().contains("ended unfinished at question 1 with 1 players"));
	}

	@Test
	void theMetricsAreFewAndHaveWhatIsAskedFor() throws Exception {
		var response = get("/actuator/prometheus");

		assertThat(response.statusCode()).isEqualTo(200);
		assertThat(response.body()).contains("sunquizzed_games_running", "sunquizzed_players", "sunquizzed_connections",
				"sunquizzed_errors_total{code=\"internal_error\"}", "jvm_memory_used_bytes", "hikaricp_connections_active",
				"hikaricp_connections_max", "sunquizzed_media_used_bytes 0.0",
				"sunquizzed_media_allowed_bytes 1.073741824E11");
		assertThat(response.body().lines().filter(line -> !line.startsWith("#")))
				.allMatch(line -> line.matches("(sunquizzed|jvm_memory|hikaricp_connections|process_uptime).*"));
	}

	/** A database error quotes the row that it is about, unless told not to. */
	@Test
	void aDatabaseErrorDoesNotQuoteValues() {
		jdbc.sql("CREATE TEMPORARY TABLE quoted (name text UNIQUE)").update();
		var insert = "WITH one AS (INSERT INTO quoted VALUES (:name)) INSERT INTO quoted VALUES (:name)";

		org.assertj.core.api.Assertions.assertThatThrownBy(() -> jdbc.sql(insert).param("name", NICKNAME).update())
				.hasStackTraceContaining("duplicate key")
				.satisfies(failure -> {
					var trace = new java.io.StringWriter();
					failure.printStackTrace(new java.io.PrintWriter(trace));
					assertThat(trace.toString()).doesNotContain(NICKNAME);
				});
	}

	private double metric(String name) {
		try {
			var found = Pattern.compile("^" + Pattern.quote(name) + " (\\S+)$", Pattern.MULTILINE)
					.matcher(get("/actuator/prometheus").body());
			assertThat(found.find()).as(name).isTrue();
			return Double.parseDouble(found.group(1));
		}
		catch (Exception failure) {
			throw new AssertionError(failure);
		}
	}

	private static void await(java.util.function.BooleanSupplier condition) throws InterruptedException {
		long deadline = System.nanoTime() + Duration.ofSeconds(10).toNanos();
		while (!condition.getAsBoolean()) {
			assertThat(System.nanoTime()).isLessThan(deadline);
			Thread.sleep(50);
		}
	}
}
