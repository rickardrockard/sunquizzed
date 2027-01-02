package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Player.host;
import static sunquizzed.account.Player.join;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import sunquizzed.game.LiveClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Practising alone, see "Practice" in {@code docs/contracts/alone.md}. */
class PracticeApiTest extends AccountTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final String WHICH_PLANETS = """
			{"rows":[[{"id":"a1","blocks":[{"id":"q","block":"text","text":"Which?"}]}],
			  [{"id":"a2","blocks":[{"id":"b1","block":"text","text":"Mars"},{"id":"b2","block":"text","text":"Moon"},
			   {"id":"b3","block":"text","text":"Venus"}]}]],
			 "asks":[{"id":"k1","do":"click","blocks":["b1","b2","b3"],"pick":"many","right":["b1","b3"]}]}""";

	private static final String THREE_FIELDS = """
			{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"},
			  {"id":"n","block":"field","number":true},
			  {"id":"l","block":"field","list":["Oslo","Bergen","Moss"]}]}]],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}},
			   {"id":"k2","do":"type","blocks":["n"],"right":{"value":4711.5,"full":0,"none":1000}},
			   {"id":"k3","do":"type","blocks":["l"],"right":{"items":["Bergen"]}}],
			 "minus":{"wrong":10,"missed":5}}""";

	private static final String NAME = """
			{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map",
			  "view":{"west":-25,"south":34,"east":45,"north":71},"layers":["borders","names"],
			  "marks":[{"area":"SE"},{"area":"NO"},{"area":"FI"}]}]}]],
			 "asks":[{"id":"k1","do":"name","blocks":["m"]}],"minus":{"wrong":7}}""";

	private static final String PIN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map",
			  "view":{"west":-25,"south":34,"east":45,"north":71},"layers":["borders","townNames"]}]}]],
			 "asks":[{"id":"k1","do":"pin","blocks":["m"],
			   "right":{"lat":42.6977,"lon":23.3219,"name":"Secretia","full":50,"none":1000}}]}""";

	private static final String PLACE_NEAR = """
			{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"scale","min":1900,"max":2000},
			  {"id":"t3","block":"text","text":"Moon"},{"id":"t1","block":"text","text":"Wall"},
			  {"id":"t2","block":"text","text":"Euro"}]}]],
			 "asks":[{"id":"k1","do":"place","blocks":["t3","t1","t2"],"on":"s","rule":"near",
			   "right":{"values":{"t3":1969,"t1":1989,"t2":1999},"full":0,"none":20}}],"minus":{"missed":3}}""";

	private static final String PLACE_ORDER = PLACE_NEAR.replace("\"rule\":\"near\"", "\"rule\":\"order\"")
			.replace(",\"full\":0,\"none\":20", "");

	private static final String DRAG = """
			{"rows":[[{"id":"a1","blocks":[{"id":"b2","block":"text","text":"Eagle"},
			  {"id":"b1","block":"text","text":"Whale"},{"id":"b3","block":"text","text":"Owl"}]}],
			  [{"id":"a2","blocks":[{"id":"h1","block":"text","text":"Mammals"}]},
			   {"id":"a3","blocks":[{"id":"h2","block":"text","text":"Birds"}]}]],
			 "asks":[{"id":"k1","do":"drag","blocks":["b2","b1","b3"],"to":["a2","a3"],
			   "right":{"b2":"a3","b1":"a2","b3":"a3"}}],"minus":{"wrong":2,"missed":1}}""";

	private static final String CLUES = """
			{"rows":[[{"id":"a1","blocks":[{"id":"c1","block":"text","text":"First clue"},
			  {"id":"c2","block":"text","text":"SecondClue","step":2},
			  {"id":"c3","block":"text","text":"ThirdClue","step":3},
			  {"id":"f","block":"field"}]}]],
			 "stepPoints":[500,100],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}}]}""";

	/** With the file in {@code %s}. */
	private static final String SOUND = """
			{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"media","file":"%s","kind":"sound",
			   "parts":[{"from":0,"to":0.75},{"from":0.87,"to":1.43,"step":2}]},
			  {"id":"f","block":"field"}]}]],
			 "stepPoints":[500],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}}]}""";

	private Browser anna;

	@BeforeEach
	void logIn() {
		pass(Duration.ofDays(6));
		anna = loggedIn("anna");
	}

	/** The rows of files that no upload made: other tests count and remove files. */
	@AfterEach
	void removeFiles() {
		jdbc.sql("DELETE FROM quiz").update();
		jdbc.sql("DELETE FROM media WHERE label = 'Song'").update();
	}

	private Browser loggedIn(String name) {
		var browser = browser();
		browser.logIn(name + "-" + UUID.randomUUID());
		return browser;
	}

	private String quiz(String... designs) {
		String id = json(anna.change("POST", "/api/quizzes", "{\"title\":\"Practised\"}"), 201).path("id").asString();
		for (int i = 0; i < designs.length; i++) {
			json(anna.change("POST", "/api/quizzes/" + id + "/questions?version=" + (i + 1), question(designs[i])),
					201);
		}
		return id;
	}

	private static String question(String design) {
		return """
				{"id":"%s","timing":"limit","timeLimitSeconds":60,"readingTimeSeconds":0,"maxPoints":1000,
				 "design":%s}""".formatted(UUID.randomUUID(), design);
	}

	/** A sound of anna's. Only its row: nothing reads the file, and an upload needs a folder of its own. */
	private String sound() {
		String file = UUID.randomUUID() + ".mp3";
		jdbc.sql("""
				INSERT INTO media (name, owner_id, label, bytes, created_at, ready)
				SELECT ?, owner_id, 'Song', 1, now(), true FROM quiz LIMIT 1""").param(file).update();
		return SOUND.formatted(file);
	}

	private String[] everyKind() {
		quiz();
		return new String[] { WHICH_PLANETS, THREE_FIELDS, NAME, PIN, PLACE_NEAR, PLACE_ORDER, DRAG, CLUES,
				sound() };
	}

	private static HttpResponse<String> check(Browser browser, String quiz, int version, int number, String more) {
		return browser.change("POST", "/api/practice/check",
				"{\"quizId\":\"%s\",\"version\":%d,\"number\":%d%s}".formatted(quiz, version, number, more));
	}

	private static HttpResponse<String> results(Browser browser, String which, int version, String... answers) {
		return browser.change("POST", "/api/practice/results",
				"{%s,\"version\":%d,\"answers\":[%s]}".formatted(which, version, String.join(",", answers)));
	}

	private static String own(String quiz) {
		return "\"quizId\":\"" + quiz + "\"";
	}

	@Test
	void nothingThatIsRightAndNoClueToComeIsInAQuizOrAQuestion() {
		String quiz = quiz(everyKind());
		String path = "?quizId=" + quiz;

		var whole = anna.get("/api/practice" + path);
		var read = json(whole, 200);

		assertThat(read.path("version").asInt()).isEqualTo(10);
		assertThat(read.has("best")).isFalse();
		assertThat(read.path("questions")).hasSize(9);
		var seen = new ArrayList<String>();
		seen.add(whole.body());
		for (int number = 1; number <= 9; number++) {
			var question = read.path("questions").get(number - 1);
			assertThat(question.path("timing").asString()).isEqualTo("none");
			assertThat(question.path("playback").asString()).isEqualTo("players");
			assertThat(question.path("maxPoints").asInt()).isEqualTo(1000);
			var first = anna.get("/api/practice/question" + path + "&version=10&number=" + number);
			assertThat(json(first, 200)).isEqualTo(question);
		}
		String clue = "/api/practice/question" + path + "&version=10&number=8&step=2";
		var second = anna.get(clue);
		assertThat(json(second, 200).path("maxPoints").asInt()).isEqualTo(500);
		assertThat(json(second, 200).path("stepCount").asInt()).isEqualTo(3);
		assertThat(second.body()).contains("SecondClue").doesNotContain("ThirdClue", "Ztockholm", "\"right\"");
		var laterPart = anna.get("/api/practice/question" + path + "&version=10&number=9&step=2");
		assertThat(json(laterPart, 200).at("/design/rows/0/0/blocks/0/parts/1/from").asDouble()).isEqualTo(0.87);
		assertThat(laterPart.body()).doesNotContain("Ztockholm", "\"right\"");
		for (String body : seen) {
			// What each kind of ask holds as right, the clues to come, and the part of the sound to come.
			assertThat(body).doesNotContain("\"right\"", "solution", "Ztockholm", "4711.5", "Secretia", "42.6977",
					"23.3219", "1969", "1989", "1999", "SecondClue", "ThirdClue", "0.87", "1.43");
		}
		// The names that would tell what is marked.
		assertThat(read.at("/questions/2/design/rows/0/0/blocks/0/layers").toString()).isEqualTo("[\"borders\"]");
		// Neither the order of the things, which may be the right one.
		assertThat(read.at("/questions/5/design/asks/0/blocks").toString()).isEqualTo("[\"t1\",\"t2\",\"t3\"]");
	}

	@Test
	void theQuizHasItsPagesAtTheirPlaces() {
		String field = """
				{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Ztockholm"]}}]}""";
		var flag = json(anna.get("/api/flags"), 200).at("/flags/0/file").asString();
		String page = """
				{"rows":[[{"id":"a1","blocks":[{"id":"g","block":"media","file":"%s"}]}]],"asks":[]}"""
				.formatted(flag);
		String quiz = quiz(field);
		var before = json(anna.get("/api/practice?quizId=" + quiz), 200);
		assertThat(before.path("pages").isArray()).isTrue();
		assertThat(before.path("pages")).isEmpty();

		String body = "{\"id\":\"%s\",\"design\":%s}".formatted(UUID.randomUUID(), page);
		String first = json(anna.get("/api/quizzes/" + quiz), 200).at("/questions/0/id").asString();
		json(anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=2&before=" + first, body), 201);
		json(anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=3",
				"{\"id\":\"%s\",\"design\":%s}".formatted(UUID.randomUUID(), page)), 201);

		var read = json(anna.get("/api/practice?quizId=" + quiz), 200);

		assertThat(read.path("questions")).hasSize(1);
		assertThat(read.path("pages")).hasSize(2);
		assertThat(read.at("/pages/0/after").asInt()).isZero();
		assertThat(read.at("/pages/1/after").asInt()).isEqualTo(1);
		// Shown as an open question is: the country of a flag is not told.
		assertThat(read.at("/pages/0/design/rows/0/0/blocks/0/block").asString()).isEqualTo("media");
		assertThat(read.at("/pages/0/design/rows/0/0/blocks/0/kind").asString()).isEqualTo("flag");
		assertThat(read.path("pages").toString()).doesNotContain("\"country\"");
		// Neither check nor results count them.
		json(check(anna, quiz, 4, 1, ""), 200);
		assertThat(check(anna, quiz, 4, 2, "").statusCode()).isEqualTo(400);
		assertThat(json(results(anna, own(quiz), 4, "null"), 200).at("/latest/parts").asInt()).isEqualTo(1);
	}

	private record Case(int question, String answer, String rulings, int step) {
	}

	@Test
	void checkGivesWhatALiveGameGivesForTheSameAnswer() throws Exception {
		String quiz = quiz(everyKind());
		List<Case> cases = List.of(
				new Case(1, "{\"k1\":[\"b1\",\"b3\"]}", null, 1),
				new Case(2, "{\"k1\":\"Olso\",\"k2\":4211.5,\"k3\":\"Moss\"}", "{\"k1\":true}", 1),
				new Case(3, "{\"k1\":{\"SE\":\"SE\",\"NO\":\"FI\"}}", null, 1),
				new Case(4, "{\"k1\":{\"lat\":45.0,\"lon\":23.0}}", null, 1),
				new Case(5, "{\"k1\":{\"t3\":1969,\"t1\":1979}}", null, 1),
				new Case(6, "{\"k1\":{\"t3\":1950,\"t1\":1940,\"t2\":1960}}", null, 1),
				new Case(7, "{\"k1\":{\"b2\":\"a3\",\"b1\":\"a3\"}}", null, 1),
				new Case(8, "{\"k1\":\"Olso\"}", "{\"k1\":false}", 2),
				new Case(9, "{\"k1\":\" ztockholm \"}", null, 2));
		var game = host(anna, quiz);
		var bo = loggedIn("bo");
		String token = join(bo, game, "Bo");
		var cleo = loggedIn("cleo");
		String silent = join(cleo, game, "Cleo");
		game.advance("LOBBY", 0);

		for (Case one : cases) {
			int number = one.question();
			String proof = anna.cookie("XSRF-TOKEN");
			if (one.step() > 1) {
				assertThat(anna.send("POST", "/api/games/" + game.pin() + "/advance",
						"{\"state\":\"QUESTION_OPEN\",\"questionNumber\":%d,\"step\":1}".formatted(number),
						"Game-Token", game.token(), "X-XSRF-TOKEN", proof).statusCode()).isEqualTo(204);
			}
			assertThat(bo.send("POST", "/api/games/" + game.pin() + "/answers",
					"{\"questionNumber\":%d,\"answer\":%s}".formatted(number, one.answer()), "Game-Token", token,
					"X-XSRF-TOKEN", bo.cookie("XSRF-TOKEN")).statusCode()).as("%s", one).isEqualTo(204);
			// Closes it, after the steps that are left.
			int steps = number == 8 ? 3 : number == 9 ? 2 : 1;
			for (int step = one.step(); step <= steps; step++) {
				assertThat(anna.send("POST", "/api/games/" + game.pin() + "/advance",
						"{\"state\":\"QUESTION_OPEN\",\"questionNumber\":%d,\"step\":%d}".formatted(number, step),
						"Game-Token", game.token(), "X-XSRF-TOKEN", proof).statusCode()).isEqualTo(204);
			}
			if (one.rulings() != null) {
				assertThat(anna.send("POST", "/api/games/" + game.pin() + "/rulings",
						"{\"questionNumber\":%d,\"rulings\":[{\"ask\":\"k1\",\"key\":\"olso\",\"correct\":%s}]}"
								.formatted(number, one.rulings().contains("true")),
						"Game-Token", game.token(), "X-XSRF-TOKEN", proof).statusCode()).isEqualTo(204);
			}
			String more = ",\"step\":" + one.step() + ",\"answer\":" + one.answer()
					+ (one.rulings() == null ? "" : ",\"rulings\":" + one.rulings());
			var practised = json(check(anna, quiz, 10, number, more), 200);
			assertSame(token, number, practised);
			// "Show the answer" is as a player who sent none.
			var shown = json(check(anna, quiz, 10, number, ",\"step\":" + steps), 200);
			try (var player = LiveClient.subscribed(port(), silent)) {
				var live = player.stateWhere(state -> state.path("state").asString().equals("QUESTION_CLOSED"));
				assertThat(shown.path("result")).as("%s", one).isEqualTo(live.path("result"));
			}
			game.advance("QUESTION_CLOSED", number);
			if (number < cases.size()) {
				game.advance("LEADERBOARD", number);
			}
		}
	}

	@Test
	void pointsForEachAnswerAndByNumberRightAreGivenAsInALiveGame() throws Exception {
		String own = THREE_FIELDS.replace("\"do\":\"type\",\"blocks\":[\"f\"]", "\"do\":\"type\",\"points\":7,\"blocks\":[\"f\"]")
				.replace("\"do\":\"type\",\"blocks\":[\"l\"]", "\"do\":\"type\",\"points\":2000,\"blocks\":[\"l\"]");
		String counted = THREE_FIELDS.replace("\"minus\":{\"wrong\":10,\"missed\":5}", "\"pointsByCount\":[1,2,5]");
		String quiz = quiz(own);
		String body = question(counted);
		assertFault(anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=2", body), "/maxPoints",
				"invalid");
		json(anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=2",
				body.replace("\"maxPoints\":1000", "\"maxPoints\":5")), 201);
		var game = host(anna, quiz);
		var bo = loggedIn("bo");
		String token = join(bo, game, "Bo");
		join(loggedIn("cleo"), game, "Cleo");
		game.advance("LOBBY", 0);
		// The number is halfway: 500 of the question's 1000.
		String answer = "{\"k1\":\"Olso\",\"k2\":4211.5,\"k3\":\"Bergen\"}";
		var points = List.of(2507, 5);
		for (int number = 1; number <= 2; number++) {
			assertThat(bo.send("POST", "/api/games/" + game.pin() + "/answers",
					"{\"questionNumber\":%d,\"answer\":%s}".formatted(number, answer), "Game-Token", token,
					"X-XSRF-TOKEN", bo.cookie("XSRF-TOKEN")).statusCode()).isEqualTo(204);
			game.advance("QUESTION_OPEN", number);
			assertThat(anna.send("POST", "/api/games/" + game.pin() + "/rulings",
					"{\"questionNumber\":%d,\"rulings\":[{\"ask\":\"k1\",\"key\":\"olso\",\"correct\":true}]}"
							.formatted(number),
					"Game-Token", game.token(), "X-XSRF-TOKEN", anna.cookie("XSRF-TOKEN")).statusCode())
					.isEqualTo(204);
			var practised = json(check(anna, quiz, 3, number, ",\"answer\":" + answer + ",\"rulings\":{\"k1\":true}"),
					200);
			assertSame(token, number, practised);
			assertThat(practised.at("/result/points").asInt()).isEqualTo(points.get(number - 1));
			game.advance("QUESTION_CLOSED", number);
			if (number < 2) {
				game.advance("LEADERBOARD", number);
			}
		}

		String entry = "{\"answer\":%s,\"rulings\":{\"k1\":true}}".formatted(answer);
		var kept = json(results(anna, own(quiz), 3, entry, entry), 200).path("latest");
		assertThat(kept.path("points").asInt()).isEqualTo(2512);
		// 7, 1000 and 2000 of the first, and the last number of the second.
		assertThat(kept.path("maxPoints").asInt()).isEqualTo(3012);
	}

	private void assertSame(String token, int number, JsonNode practised) throws Exception {
		try (var player = LiveClient.subscribed(port(), token)) {
			var live = player.stateWhere(state -> state.path("state").asString().equals("QUESTION_CLOSED"));
			assertThat(practised.path("result")).as("result of %s", number).isEqualTo(live.path("result"));
			assertThat(practised.path("solution")).as("solution of %s", number).isEqualTo(live.path("solution"));
			assertThat(practised.path("design")).as("design of %s", number).isEqualTo(live.at("/question/design"));
			assertThat(practised.has("unruled")).isFalse();
		}
	}

	@Test
	void whoeverPractisesRulesOnATypedTextThatIsNotListed() {
		String quiz = quiz(THREE_FIELDS);
		String answer = ",\"answer\":{\"k1\":\"Olso\",\"k3\":\"Bergen\"}";

		var asked = json(check(anna, quiz, 2, 1, answer), 200);

		assertThat(asked.path("unruled").toString()).isEqualTo("[\"k1\"]");
		assertThat(asked.has("result")).isFalse();
		assertThat(asked.at("/solution/k1/texts").toString()).isEqualTo("[\"Ztockholm\"]");
		var accepted = json(check(anna, quiz, 2, 1, answer + ",\"rulings\":{\"k1\":true}"), 200);
		assertThat(accepted.at("/result/right").asInt()).isEqualTo(2);
		assertThat(accepted.at("/solution/k1/texts").toString()).isEqualTo("[\"Ztockholm\",\"Olso\"]");
		assertThat(json(check(anna, quiz, 2, 1, answer + ",\"rulings\":{\"k1\":false}"), 200).at("/result/right")
				.asInt()).isEqualTo(1);
		// Without a ruling it is wrong in the results.
		var unruled = json(results(anna, own(quiz), 2, "{%s}".formatted(answer.substring(1))), 200);
		assertThat(unruled.at("/latest/right").asInt()).isEqualTo(1);
		assertThat(unruled.at("/latest/points").asInt()).isEqualTo(985);
		assertThat(unruled.at("/latest/parts").asInt()).isEqualTo(3);
		assertThat(unruled.at("/latest/maxPoints").asInt()).isEqualTo(3000);
		assertThat(json(results(anna, own(quiz), 2, "{%s,\"rulings\":{\"k1\":true}}".formatted(answer.substring(1))),
				200).at("/latest/right").asInt()).isEqualTo(2);
		// A listed text, a list and an ask without an answer need no ruling.
		assertFault(check(anna, quiz, 2, 1, ",\"answer\":{\"k1\":\"ztockholm\"},\"rulings\":{\"k1\":false}"),
				"/rulings/k1", "unknown");
		assertFault(check(anna, quiz, 2, 1, answer + ",\"rulings\":{\"k3\":true}"), "/rulings/k3", "unknown");
		assertFault(check(anna, quiz, 2, 1, ",\"rulings\":{\"k1\":true}"), "/rulings/k1", "unknown");
		assertFault(results(anna, own(quiz), 2, "{\"rulings\":{\"k1\":true}}"), "/answers/0/rulings/k1", "unknown");
		assertProblem(check(anna, quiz, 2, 1, answer + ",\"rulings\":{\"k1\":\"yes\"}"), 400, "Bad Request",
				"malformed_request");
		assertProblem(check(anna, quiz, 2, 1, answer + ",\"rulings\":[true]"), 400, "Bad Request",
				"malformed_request");
	}

	private static HttpResponse<String> part(Browser browser, String quiz, int version, int number, String more) {
		return check(browser, quiz, version, number, ",\"part\":true" + more);
	}

	@Test
	void onePartIsJudgedWithNoWordAboutTheOthers() {
		String sort = DRAG;
		String quiz = quiz(NAME, sort, THREE_FIELDS);

		var named = json(part(anna, quiz, 4, 1, ",\"answer\":{\"k1\":{\"NO\":\"FI\"}}"), 200);

		assertThat(named).isEqualTo(JSON.readTree("{\"solution\":{\"k1\":{\"NO\":\"NO\"}},\"shares\":{\"k1\":{\"NO\":0.0}}}"));
		var right = json(part(anna, quiz, 4, 1, ",\"answer\":{\"k1\":{\"SE\":\"SE\"}}"), 200);
		assertThat(right.at("/shares/k1/SE").asDouble()).isEqualTo(1);

		var sorted = json(part(anna, quiz, 4, 2, ",\"answer\":{\"k1\":{\"b1\":\"a3\"}}"), 200);

		assertThat(sorted.path("solution").toString()).isEqualTo("{\"k1\":{\"b1\":\"a2\"}}");
		assertThat(sorted.at("/shares/k1/b1").asDouble()).isZero();

		var typed = json(part(anna, quiz, 4, 3, ",\"answer\":{\"k1\":\"Olso\"}"), 200);

		assertThat(typed.path("unruled").toString()).isEqualTo("[\"k1\"]");
		assertThat(typed.path("shares").toString()).isEqualTo("{}");
		assertThat(typed.path("solution").propertyNames()).containsExactly("k1");
		assertThat(json(part(anna, quiz, 4, 3, ",\"answer\":{\"k1\":\"Olso\"},\"rulings\":{\"k1\":true}"), 200)
				.at("/shares/k1").asDouble()).isEqualTo(1);
		assertFault(part(anna, quiz, 4, 1, ""), "/answer", "required");
	}

	@Test
	void partsThatDependOnEachOtherAreNotJudgedOneByOne() {
		String quiz = quiz(PLACE_ORDER, WHICH_PLANETS);

		assertFault(part(anna, quiz, 3, 1, ",\"answer\":{\"k1\":{\"t1\":1950}}"), "/answer/k1", "invalid");
		assertFault(part(anna, quiz, 3, 2, ",\"answer\":{\"k1\":[\"b1\"]}"), "/answer/k1", "invalid");
	}

	private static void assertFault(HttpResponse<String> response, String pointer, String code) {
		var problem = json(response, 400);
		assertThat(problem.path("code").asString()).isEqualTo("validation_failed");
		assertThat(problem.at("/errors/0/pointer").asString()).as(response.body()).isEqualTo(pointer);
		assertThat(problem.at("/errors/0/code").asString()).isEqualTo(code);
		assertThat(problem.path("errors")).hasSize(1);
	}

	@Test
	void onlyAUsersOwnQuizAsItIsNowIsPractised() {
		String quiz = quiz(CLUES);
		var bo = loggedIn("bo");
		var guest = browser();
		String path = "/api/practice?quizId=" + quiz;

		assertProblem(guest.get(path), 401, "Unauthorized", "login_required");
		assertProblem(guest.get("/api/practice/best"), 401, "Unauthorized", "login_required");
		assertProblem(check(guest, quiz, 2, 1, ""), 401, "Unauthorized", "login_required");
		assertProblem(results(guest, own(quiz), 2, "null"), 401, "Unauthorized", "login_required");
		assertProblem(anna.send("POST", "/api/practice/results", "{%s,\"version\":2,\"answers\":[null]}"
				.formatted(own(quiz))), 403, "Forbidden", "csrf_failed");
		assertProblem(bo.get(path), 404, "Not Found", "quiz_not_found");
		assertProblem(check(bo, quiz, 2, 1, ""), 404, "Not Found", "quiz_not_found");
		assertProblem(results(bo, own(quiz), 2, "null"), 404, "Not Found", "quiz_not_found");
		assertProblem(anna.get("/api/practice?quizId=" + UUID.randomUUID()), 404, "Not Found", "quiz_not_found");
		assertProblem(anna.get("/api/practice?readyId=nothing&language=sv"), 404, "Not Found", "quiz_not_found");
		assertProblem(anna.get("/api/practice?quizId=1"), 400, "Bad Request", "malformed_request");
		assertProblem(anna.get(path.replace("?", "/question?") + "&version=x&number=1"), 400, "Bad Request",
				"malformed_request");

		assertProblem(anna.get(path.replace("?", "/question?") + "&version=1&number=1"), 409, "Conflict",
				"quiz_changed");
		assertProblem(check(anna, quiz, 1, 1, ""), 409, "Conflict", "quiz_changed");
		assertProblem(results(anna, own(quiz), 3, "null"), 409, "Conflict", "quiz_changed");

		assertFault(anna.get("/api/practice"), "/quizId", "required");
		assertFault(anna.get(path + "&readyId=europe-countries"), "/readyId", "invalid");
		assertFault(anna.get("/api/practice?readyId=europe-countries"), "/language", "required");
		assertFault(anna.get("/api/practice?readyId=europe-countries&language=no"), "/language", "unknown");
		assertFault(anna.get(path.replace("?", "/question?") + "&number=1"), "/version", "required");
		assertFault(anna.get(path.replace("?", "/question?") + "&version=2&number=2"), "/number", "out_of_range");
		assertFault(anna.get(path.replace("?", "/question?") + "&version=2&number=1&step=4"), "/step",
				"out_of_range");
		assertFault(check(anna, quiz, 2, 0, ""), "/number", "out_of_range");
		assertFault(check(anna, quiz, 2, 1, ",\"step\":0"), "/step", "out_of_range");
		assertFault(check(anna, quiz, 2, 1, ",\"answer\":{}"), "/answer/k1", "required");
		assertFault(check(anna, quiz, 2, 1, ",\"answer\":{\"k1\":\"a\",\"k9\":1}"), "/answer/k9", "unknown");
		assertFault(check(anna, quiz, 2, 1, ",\"answer\":{\"k1\":\"" + "x".repeat(101) + "\"}"), "/answer/k1",
				"too_long");
		assertProblem(check(anna, quiz, 2, 1, ",\"answer\":{\"k1\":5}"), 400, "Bad Request", "malformed_request");
		assertProblem(check(anna, quiz, 2, 1, ",\"step\":1.5"), 400, "Bad Request", "malformed_request");
		assertFault(results(anna, own(quiz), 2), "/answers", "mismatch");
		assertFault(results(anna, own(quiz), 2, "null", "null"), "/answers", "mismatch");
		assertFault(results(anna, own(quiz), 2, "{\"step\":4}"), "/answers/0/step", "out_of_range");
		assertFault(results(anna, own(quiz), 2, "{\"answer\":{\"k1\":\"a\",\"k9\":1}}"), "/answers/0/answer/k9", "unknown");
		assertFault(anna.change("POST", "/api/practice/results", "{%s,\"version\":2}".formatted(own(quiz))),
				"/answers", "required");
		assertThat(jdbc.sql("SELECT count(*) FROM practice_best").query(Integer.class).single()).isZero();
	}

	@Test
	void aBodyLargerThanAnyAnswersIsRefusedBeforeItIsRead() {
		String quiz = quiz(CLUES);
		String large = ",\"answer\":{\"k1\":\"" + "x".repeat(1 << 20) + "\"}";

		assertProblem(check(anna, quiz, 2, 1, large), 413, "Content Too Large", "request_too_large");
		assertProblem(results(anna, own(quiz), 2, "{%s}".formatted(large.substring(1))), 413, "Content Too Large",
				"request_too_large");
	}

	@Test
	void aQuizWithoutQuestionsIsNotPractised() {
		String empty = quiz();

		assertProblem(anna.get("/api/practice?quizId=" + empty), 409, "Conflict", "quiz_not_playable");
	}

	@Test
	void theBestIsMostPointsThenMostRightAndOneOfANewerVersionReplacesIt() {
		String quiz = quiz(NAME, WHICH_PLANETS);
		String two = "{\"answer\":{\"k1\":{\"SE\":\"SE\",\"NO\":\"NO\"}}}";
		String one = "{\"answer\":{\"k1\":{\"SE\":\"SE\"}}}";

		var first = json(results(anna, own(quiz), 3, two, "null"), 200);

		assertThat(first.path("better").asBoolean()).isTrue();
		assertThat(first.path("best")).isEqualTo(first.path("latest"));
		assertThat(first.at("/best/right").asInt()).isEqualTo(2);
		assertThat(first.at("/best/parts").asInt()).isEqualTo(4);
		assertThat(first.at("/best/points").asInt()).isEqualTo(2000);
		assertThat(first.at("/best/maxPoints").asInt()).isEqualTo(4000);
		assertThat(first.at("/best/at").asString()).isNotBlank();

		pass(Duration.ofMinutes(1));
		var equal = json(results(anna, own(quiz), 3, two, "null"), 200);
		assertThat(equal.path("better").asBoolean()).isFalse();
		assertThat(equal.path("best")).isEqualTo(first.path("best"));
		assertThat(equal.at("/latest/at")).isNotEqualTo(first.at("/best/at"));
		var worse = json(results(anna, own(quiz), 3, one, "null"), 200);
		assertThat(worse.path("better").asBoolean()).isFalse();
		assertThat(worse.path("best")).isEqualTo(first.path("best"));
		var more = json(results(anna, own(quiz), 3, two, "{\"answer\":{\"k1\":[\"b1\",\"b3\"]}}"), 200);
		assertThat(more.path("better").asBoolean()).isTrue();
		assertThat(more.at("/best/points").asInt()).isEqualTo(3000);
		assertThat(json(anna.get("/api/practice?quizId=" + quiz), 200).path("best")).isEqualTo(more.path("best"));

		json(anna.change("PATCH", "/api/quizzes/" + quiz + "?version=3", "{\"title\":\"Again\"}"), 200);
		var newer = json(results(anna, own(quiz), 4, one, "null"), 200);
		assertThat(newer.path("better").asBoolean()).isTrue();
		assertThat(newer.path("best")).isEqualTo(newer.path("latest"));

		var list = json(anna.get("/api/practice/best"), 200).path("best");
		assertThat(list).hasSize(1);
		assertThat(list.get(0).path("quizId").asString()).isEqualTo(quiz);
		assertThat(list.get(0).path("points").asInt()).isEqualTo(1000);
		assertThat(list.get(0).has("readyId") || list.get(0).has("smallIslands")).isFalse();
		assertThat(json(loggedIn("bo").get("/api/practice/best"), 200).path("best")).isEmpty();
	}

	@Test
	void ofEqualPointsMoreRightIsBetter() {
		String quiz = quiz("""
				{"rows":[[{"id":"a1","blocks":[{"id":"n","block":"field","number":true},
				  {"id":"m","block":"field","number":true}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["n"],"right":{"value":100,"full":0,"none":10}},
				   {"id":"k2","do":"type","blocks":["m"],"right":{"value":100,"full":0,"none":10}}]}""");
		// One part all right, or both half right.
		var one = json(results(anna, own(quiz), 2, "{\"answer\":{\"k1\":100}}"), 200);
		var two = json(results(anna, own(quiz), 2, "{\"answer\":{\"k1\":105,\"k2\":95}}"), 200);
		var again = json(results(anna, own(quiz), 2, "{\"answer\":{\"k2\":100}}"), 200);

		assertThat(List.of(one.at("/latest/points").asInt(), two.at("/latest/points").asInt()))
				.containsExactly(1000, 1000);
		assertThat(two.path("better").asBoolean()).isTrue();
		assertThat(two.at("/best/right").asInt()).isEqualTo(2);
		assertThat(again.path("better").asBoolean()).isFalse();
		assertThat(again.path("best")).isEqualTo(two.path("best"));
	}

	@Test
	void aReadyQuizHasOneBestWithSmallIslandsAndOneWithoutInEitherLanguage() {
		String swedish = "\"readyId\":\"oceania-countries\",\"language\":\"sv\"";
		String english = "\"readyId\":\"oceania-countries\",\"language\":\"en\"";
		var read = json(anna.get("/api/practice?readyId=oceania-countries&language=sv"), 200);
		var other = json(anna.get("/api/practice?readyId=oceania-countries&language=en"), 200);
		int version = read.path("version").asInt();
		assertThat(other.path("version").asInt()).isEqualTo(version);
		assertThat(other.path("title").asString()).isNotEqualTo(read.path("title").asString());
		var large = json(anna.get("/api/practice?readyId=oceania-countries&language=sv&smallIslands=false"), 200);
		assertThat(large.path("version").asInt()).isNotEqualTo(version);
		String checked = "{%s,\"version\":%d,\"number\":1,\"answer\":{\"k1\":{\"AU\":\"AU\"}}}";
		assertThat(json(anna.change("POST", "/api/practice/check", checked.formatted(english, version)), 200)
				.at("/result/right").asInt()).isEqualTo(1);

		String australia = "{\"answer\":{\"k1\":{\"AU\":\"AU\"}}}";
		assertThat(json(results(anna, swedish, version, australia), 200).path("better").asBoolean()).isTrue();
		assertThat(json(results(anna, english, version, australia), 200).path("better").asBoolean()).isFalse();
		var without = json(results(anna, swedish + ",\"smallIslands\":false", large.path("version").asInt(), "null"),
				200);
		assertThat(without.path("better").asBoolean()).isTrue();
		assertThat(without.at("/best/parts").asInt()).isLessThan(
				read.at("/questions/0/design/rows/1/0/blocks/0/marks").size());

		var list = json(anna.get("/api/practice/best"), 200).path("best");
		assertThat(list).hasSize(2).allSatisfy(best -> {
			assertThat(best.path("readyId").asString()).isEqualTo("oceania-countries");
			assertThat(best.has("quizId")).isFalse();
		});
		assertThat(list.valueStream().map(best -> best.path("smallIslands").asBoolean())).containsExactlyInAnyOrder(
				true, false);

		// As if the content had changed with a new version of the app.
		jdbc.sql("UPDATE practice_best SET version = version - 1, points = 9999").update();
		var renewed = json(results(anna, english, version, "null"), 200);
		assertThat(renewed.path("better").asBoolean()).isTrue();
		assertThat(renewed.at("/best/points").asInt()).isZero();
	}

	private static <T> List<T> atOnce(List<Supplier<T>> tasks) {
		try (var threads = Executors.newFixedThreadPool(tasks.size())) {
			return tasks.stream().map(task -> threads.submit(task::get)).toList().stream().map(PracticeApiTest::get)
					.toList();
		}
	}

	private static <T> T get(Future<T> future) {
		try {
			return future.get();
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
	}

	@Test
	void ofResultsThatArriveAtOnceTheBestStays() {
		String[] marks = { "", "\"SE\":\"SE\"", "\"SE\":\"SE\",\"NO\":\"NO\"",
				"\"SE\":\"SE\",\"NO\":\"NO\",\"FI\":\"FI\"" };
		for (int round = 0; round < 3; round++) {
			String quiz = quiz(NAME);
			List<Supplier<HttpResponse<String>>> tasks = IntStream.range(0, 16).<Supplier<HttpResponse<String>>>mapToObj(i -> {
				var browser = anna.copy();
				String answer = i % 4 == 0 ? "null" : "{\"answer\":{\"k1\":{%s}}}".formatted(marks[i % 4]);
				return () -> results(browser, own(quiz), 2, answer);
			}).toList();

			var responses = atOnce(tasks).stream().map(response -> json(response, 200)).toList();

			assertThat(json(anna.get("/api/practice?quizId=" + quiz), 200).at("/best/points").asInt())
					.isEqualTo(3000);
			// Each was told of one that is no worse than its own.
			assertThat(responses).allSatisfy(response -> assertThat(response.at("/best/points").asInt())
					.isGreaterThanOrEqualTo(response.at("/latest/points").asInt()));
			assertThat(responses.stream().filter(response -> response.path("better").asBoolean()
					&& response.at("/latest/points").asInt() == 3000)).hasSize(1);
		}
		assertThat(jdbc.sql("SELECT count(*) FROM practice_best").query(Integer.class).single()).isEqualTo(3);
	}

	@Test
	void deletingAQuizOrAnAccountDeletesItsBestResults() {
		String quiz = quiz(NAME);
		String kept = quiz(NAME);
		var bo = loggedIn("bo");
		json(results(anna, own(quiz), 2, "null"), 200);
		json(results(anna, own(kept), 2, "null"), 200);
		var oceania = json(bo.get("/api/practice?readyId=oceania-countries&language=sv"), 200);
		json(results(bo, "\"readyId\":\"oceania-countries\",\"language\":\"sv\"", oceania.path("version").asInt(),
				"null"), 200);

		assertThat(anna.change("DELETE", "/api/quizzes/" + quiz + "?version=2", null).statusCode()).isEqualTo(204);

		assertThat(json(anna.get("/api/practice/best"), 200).path("best")).hasSize(1);
		assertThat(anna.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
		assertThat(jdbc.sql("SELECT ready_id FROM practice_best").query(String.class).list())
				.containsExactly("oceania-countries");
		assertThat(bo.change("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
		assertThat(jdbc.sql("SELECT count(*) FROM practice_best").query(Integer.class).single()).isZero();
	}

	@Test
	void marksThatArePlacesAreNamedByStandInsOrIdsAndTiedByTheirPosition() {
		var ready = json(anna.get("/api/practice?readyId=europe-capitals&language=sv"), 200);
		var copy = json(anna.change("POST", "/api/quizzes",
				"{\"readyId\":\"europe-capitals\",\"language\":\"sv\"}"), 201);
		String quiz = copy.path("id").asString();
		int version = copy.path("version").asInt();
		var open = json(anna.get("/api/practice?quizId=" + quiz), 200).at("/questions/0/design");
		List<String> standIns = places(open);
		assertThat(standIns).hasSameSizeAs(places(ready.at("/questions/0/design"))).startsWith("m0", "m1");
		var closed = json(check(anna, quiz, version, 1, ""), 200);
		List<String> ids = places(closed.path("design"));
		assertThat(ids).hasSameSizeAs(standIns).allMatch(id -> id.startsWith("p"));
		assertThat(closed.at("/solution/k1").valueStream().map(JsonNode::asString)).containsExactlyElementsOf(ids);

		// Half right: every other mark is given its own name, the rest that of the next.
		var first = JSON.createObjectNode();
		for (int i = 0; i < ids.size(); i++) {
			first.put(standIns.get(i), ids.get(i % 2 == 0 ? i : (i + 1) % ids.size()));
		}
		var half = json(check(anna, quiz, version, 1, ",\"answer\":{\"k1\":" + first + "}"), 200);
		int right = (ids.size() + 1) / 2;
		assertThat(half.at("/result/right").asInt()).isEqualTo(right);

		// What was right, filled in again by the stand-ins, and the rest named now.
		var again = JSON.createObjectNode();
		for (int i = 0; i < ids.size(); i++) {
			if (half.at("/result/shares/k1/" + ids.get(i)).asDouble() > 0) {
				again.put(standIns.get(i), ids.get(i));
			}
		}
		assertThat(again.size()).isEqualTo(right);
		for (int i = 1; i < ids.size(); i += 2) {
			again.put(standIns.get(i), ids.get(i));
		}
		var all = json(check(anna, quiz, version, 1, ",\"answer\":{\"k1\":" + again + "}"), 200);
		assertThat(all.at("/result/right").asInt()).isEqualTo(ids.size());
		assertThat(json(results(anna, own(quiz), version, "{\"answer\":{\"k1\":" + again + "}}"), 200)
				.at("/latest/right").asInt()).isEqualTo(ids.size());
	}

	private static List<String> places(JsonNode design) {
		return design.findValues("marks").getFirst().valueStream().map(mark -> mark.path("place").asString())
				.toList();
	}

	@Test
	void aQuizThatIsTooLargeToBePlayedIsNotPractised() {
		String quiz = quiz(CLUES);
		jdbc.sql("""
				UPDATE question SET design = jsonb_set(design, '{rows,0,0,blocks,0,text}', to_jsonb(repeat('x', 140000)))
				WHERE quiz_id = ?::uuid""").param(quiz).update();

		assertProblem(anna.get("/api/practice?quizId=" + quiz), 413, "Content Too Large", "quiz_too_large");
		assertProblem(check(anna, quiz, 2, 1, ""), 413, "Content Too Large", "quiz_too_large");
		assertProblem(results(anna, own(quiz), 2, "null"), 413, "Content Too Large", "quiz_too_large");
	}

	/** Every mark of a design's map, each named right: as large as an answer gets. */
	private static String allNamed(JsonNode question) {
		var named = JSON.createObjectNode();
		question.path("design").path("rows").forEach(row -> row.forEach(area -> area.path("blocks")
				.forEach(block -> block.path("marks")
						.forEach(mark -> named.put(mark.path("area").asString(), mark.path("area").asString())))));
		ObjectNode entry = JSON.createObjectNode();
		entry.putObject("answer").set("k1", named);
		return entry.toString();
	}

	private static long millis(Runnable task) {
		var times = IntStream.range(0, 9).mapToLong(i -> {
			long start = System.nanoTime();
			task.run();
			return System.nanoTime() - start;
		}).sorted().toArray();
		return times[times.length / 2] / 1_000_000;
	}

	/** Prints the times that ADR 0034 was built on. */
	@Test
	void theLargestQuizzesAreJudgedSoon() {
		String which = "\"readyId\":\"world-countries\",\"language\":\"sv\"";
		var world = json(anna.get("/api/practice?readyId=world-countries&language=sv"), 200);
		int version = world.path("version").asInt();
		String answer = allNamed(world.path("questions").get(0));
		measure("world-countries", which, version, answer, 1);

		// As many questions as a quiz may have, each with all countries of the world.
		String set = """
				{"rows":[[{"id":"a1","blocks":[{"id":"m1","block":"map",
				  "view":{"west":-180,"south":-60,"east":180,"north":80},"layers":["borders"],
				  "set":{"what":"countries","of":"world","islands":true}}]}]],"asks":[{"id":"k1","do":"name","blocks":["m1"]}]}""";
		String quiz = quiz(set);
		jdbc.sql("""
				INSERT INTO question (id, quiz_id, position, timing, time_limit_seconds,
						reading_time_seconds, max_points, design, format)
				SELECT gen_random_uuid(), quiz_id, n, timing, time_limit_seconds,
						reading_time_seconds, max_points, design, format
				FROM question CROSS JOIN generate_series(2, 100) n WHERE quiz_id = ?::uuid""").param(quiz).update();
		var whole = json(anna.get("/api/practice?quizId=" + quiz), 200);
		assertThat(whole.path("questions")).hasSize(100);
		String entry = allNamed(whole.path("questions").get(0));
		measure("100 questions", own(quiz), 2, entry, 100);
	}

	private void measure(String name, String which, int version, String entry, int questions) {
		String check = "{%s,\"version\":%d,\"number\":1,%s".formatted(which, version, entry.substring(1));
		String[] answers = IntStream.range(0, questions).mapToObj(i -> entry).toArray(String[]::new);
		long checking = millis(() -> json(anna.change("POST", "/api/practice/check", check), 200));
		var sent = new ArrayList<JsonNode>();
		long keeping = millis(() -> sent.add(json(results(anna, which, version, answers), 200)));
		int bytes = String.join(",", answers).length();
		assertThat(sent.getFirst().at("/latest/right").asInt()).isEqualTo(sent.getFirst().at("/latest/parts").asInt());
		System.out.printf("Practice, %s (%d parts, %d bytes of answers): check %d ms, results %d ms%n", name,
				sent.getFirst().at("/latest/parts").asInt(), bytes, checking, keeping);
		assertThat(checking).isLessThan(5_000);
		assertThat(keeping).isLessThan(10_000);
	}
}
