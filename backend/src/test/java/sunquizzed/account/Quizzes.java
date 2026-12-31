package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The requests about quizzes that these tests make. */
final class Quizzes {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private Quizzes() {
	}

	/** A quiz with one question, so at version 2 and ready to play. */
	record Made(String id, String questionId) {
	}

	static String question(String id) {
		return """
				{"id":"%s","timeLimitSeconds":20,
				 "readingTimeSeconds":0,"maxPoints":1000,"design":{"rows":[[{"id":"x1","blocks":[{"id":"q","block":"text","text":"?"}]}],
				  [{"id":"x2","blocks":[{"id":"a","block":"text","text":"A"},
				    {"id":"b","block":"text","text":"B"}]}]],
				  "asks":[{"id":"k1","do":"click","blocks":["a","b"],"pick":"many","right":["a"]}]}}""".formatted(id);
	}

	static Made create(Browser browser, String title) {
		String id = json(browser.change("POST", "/api/quizzes", "{\"title\":\"%s\"}".formatted(title)), 201)
				.path("id")
				.asString();
		String questionId = UUID.randomUUID().toString();
		json(browser.change("POST", "/api/quizzes/" + id + "/questions?version=1", question(questionId)), 201);
		return new Made(id, questionId);
	}

	/** A quiz from before there were accounts, without a question. */
	static String ownerless(JdbcClient jdbc, String title) {
		String id = UUID.randomUUID().toString();
		jdbc.sql("INSERT INTO quiz (id, title, timing, version, updated_at) VALUES (?::uuid, ?, 'speed', 1, now())")
				.params(id, title)
				.update();
		return id;
	}

	static List<String> ownerless(JdbcClient jdbc) {
		return jdbc.sql("SELECT title FROM quiz WHERE owner_id IS NULL ORDER BY title").query(String.class).list();
	}

	static List<String> titles(Browser browser) {
		return json(browser.get("/api/quizzes"), 200).path("quizzes")
				.valueStream()
				.map(quiz -> quiz.path("title").asString())
				.sorted()
				.toList();
	}

	static HttpResponse<String> rename(Browser browser, String id, int version, String title) {
		return browser.change("PATCH", "/api/quizzes/" + id + "?version=" + version,
				"{\"title\":\"%s\"}".formatted(title));
	}

	static HttpResponse<String> startGame(Browser browser, String quizId) {
		return browser.change("POST", "/api/games", "{\"quizId\":\"%s\"}".formatted(quizId));
	}

	static JsonNode json(HttpResponse<String> response, int status) {
		assertThat(response.statusCode()).as(response.body()).isEqualTo(status);
		return JSON.readTree(response.body());
	}
}
