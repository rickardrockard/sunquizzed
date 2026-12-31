package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** A question and a quiz have a largest size, see "Sizes" in {@code docs/contracts/authoring.md}. */
class SizeLimitTest extends AccountTest {

	private static final int QUESTION = 128 * 1024;
	private static final int QUIZ = 2 * 1024 * 1024;

	private Browser anna;

	@BeforeEach
	void logIn() {
		anna = browser();
		anna.logIn("anna-" + UUID.randomUUID());
	}

	/** A typed text with a list of the host's own answers to choose from. */
	private static String list(String id, int answers, int length, String letter) {
		String texts = IntStream.range(0, answers)
				.mapToObj(i -> "\"%d %s\"".formatted(i, letter.repeat(length - 4)))
				.collect(Collectors.joining(","));
		return """
				{"id":"%s","timeLimitSeconds":60,"readingTimeSeconds":0,"maxPoints":1,"design":{
				 "rows":[[{"id":"a1","blocks":[{"id":"t","block":"text","text":"Which?"},{"id":"f","block":"field","list":[%s]}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"items":["0 %s"]}}]}}"""
				.formatted(id, texts, letter.repeat(length - 4));
	}

	/** About 100 kB as stored. */
	private static String large(String id) {
		return list(id, 340, 100, "漢");
	}

	private String quiz() {
		return json(anna.change("POST", "/api/quizzes", "{\"title\":\"Large\"}"), 201).path("id").asString();
	}

	private HttpResponse<String> add(String quiz, int version, String body) {
		return anna.change("POST", "/api/quizzes/" + quiz + "/questions?version=" + version, body);
	}

	private HttpResponse<String> replace(String quiz, String question, int version, String body) {
		return anna.change("PUT", "/api/quizzes/" + quiz + "/questions/" + question + "?version=" + version, body);
	}

	private HttpResponse<String> start(String quiz) {
		return anna.change("POST", "/api/games", "{\"quizId\":\"" + quiz + "\"}");
	}

	private long storedSize(String quiz) {
		return jdbc.sql("""
				SELECT coalesce(sum(octet_length(coalesce(design, block_values)::text)), 0) FROM question
				WHERE quiz_id = ?::uuid""").param(quiz).query(Long.class).single();
	}

	/** What honest quizzes need is far below the limits. */
	@Test
	void quizzesAsLargeAsHonestOnesGetAreStoredAndPlayed() {
		String world = json(anna.change("POST", "/api/quizzes",
				"{\"readyId\":\"world-countries\",\"language\":\"sv\"}"), 201).path("id").asString();
		assertThat(start(world).statusCode()).isEqualTo(201);

		String own = quiz();
		assertThat(add(own, 1, list(UUID.randomUUID().toString(), 500, 100, "å")).statusCode()).isEqualTo(201);
		assertThat(storedSize(own)).isLessThan(QUESTION);
		assertThat(start(own).statusCode()).isEqualTo(201);

		String hundred = quiz();
		for (int i = 0; i < 100; i++) {
			String id = UUID.randomUUID().toString();
			String body = i % 10 == 0 ? list(id, 100, 30, "a") : Quizzes.question(id);
			assertThat(add(hundred, i + 1, body).statusCode()).isEqualTo(201);
		}
		assertThat(storedSize(hundred)).isLessThan(QUIZ / 4);
		assertThat(start(hundred).statusCode()).isEqualTo(201);
	}

	@Test
	void aQuestionThatIsTooLargeIsRefusedAndNothingChanges() {
		String quiz = quiz();
		String large = list(UUID.randomUUID().toString(), 500, 100, "漢");
		assertProblem(add(quiz, 1, large), 413, "Content Too Large", "question_too_large");

		String id = UUID.randomUUID().toString();
		assertThat(add(quiz, 1, Quizzes.question(id)).statusCode()).isEqualTo(201);
		long size = storedSize(quiz);
		assertProblem(replace(quiz, id, 2, list(id, 500, 100, "漢")), 413, "Content Too Large",
				"question_too_large");
		assertThat(storedSize(quiz)).isEqualTo(size);
		assertThat(json(anna.get("/api/quizzes/" + quiz), 200).path("version").asInt()).isEqualTo(2);
	}

	@Test
	void aQuizThatIsTooLargeTakesNoMore() {
		String quiz = quiz();
		int version = 1;
		HttpResponse<String> response;
		do {
			response = add(quiz, version, large(UUID.randomUUID().toString()));
		}
		while (response.statusCode() == 201 && version++ < 40);

		assertProblem(response, 413, "Content Too Large", "quiz_too_large");
		assertThat(storedSize(quiz)).isBetween((long) QUIZ - QUESTION, (long) QUIZ);
		assertThat(start(quiz).statusCode()).isEqualTo(201);
	}

	/** As one that was stored before there were limits. */
	@Test
	void whatIsStoredAndTooLargeCanStillBeReadShrunkAndDeleted() {
		String quiz = quiz();
		var questions = new ArrayList<String>();
		for (int i = 0; i < 2; i++) {
			String id = UUID.randomUUID().toString();
			assertThat(add(quiz, i + 1, Quizzes.question(id)).statusCode()).isEqualTo(201);
			questions.add(id);
		}
		// Far over the limit of a quiz, and of a question.
		jdbc.sql("""
				UPDATE question SET block_values = jsonb_set(block_values, '{content,0,text}', to_jsonb(repeat('x', ?)))
				WHERE quiz_id = ?::uuid""").params(QUIZ, quiz).update();

		assertThat(json(anna.get("/api/quizzes/" + quiz), 200).path("questions")).hasSize(2);
		assertProblem(start(quiz), 413, "Content Too Large", "quiz_too_large");
		assertProblem(add(quiz, 3, Quizzes.question(UUID.randomUUID().toString())), 413, "Content Too Large",
				"quiz_too_large");
		// Made smaller, one at a time, although the quiz is still too large.
		String first = questions.get(0);
		assertThat(replace(quiz, first, 3, Quizzes.question(first)).statusCode()).isEqualTo(200);
		assertThat(anna.change("DELETE", "/api/quizzes/" + quiz + "/questions/" + questions.get(1) + "?version=4",
				null).statusCode()).isEqualTo(200);
		assertThat(start(quiz).statusCode()).isEqualTo(201);
		assertThat(anna.change("DELETE", "/api/quizzes/" + quiz + "?version=5", null).statusCode()).isEqualTo(204);
	}

	@Test
	void theLayoutOfATypeHasTheLargestSizeOfAQuestion() {
		String fields = IntStream.range(0, 4).mapToObj(field -> {
			String texts = IntStream.range(0, 500)
					.mapToObj(i -> "\"%d %s\"".formatted(i, "漢".repeat(96)))
					.collect(Collectors.joining(","));
			return "{\"id\":\"f%d\",\"block\":\"field\",\"list\":[%s]}".formatted(field, texts);
		}).collect(Collectors.joining(","));
		String asks = IntStream.range(0, 4)
				.mapToObj(i -> "{\"id\":\"k%d\",\"do\":\"type\",\"blocks\":[\"f%d\"]}".formatted(i, i))
				.collect(Collectors.joining(","));
		String type = """
				{"name":"Large","design":{"rows":[[{"id":"a1","blocks":[{"id":"t","block":"text"},%s]}]],"asks":[%s]}}"""
				.formatted(fields, asks);

		assertProblem(anna.change("POST", "/api/question-types", type), 413, "Content Too Large",
				"question_too_large");
	}

	@Test
	void theMapsOfAQuestionHoldOnlySoManyMarks() {
		String maps = IntStream.range(0, 3).mapToObj(i -> """
				{"id":"m%d","block":"map","view":{"west":-180,"south":-60,"east":180,"north":80},"layers":["borders"],
				 "set":{"what":"countries","of":"world"}}""".formatted(i)).collect(Collectors.joining(","));
		String body = """
				{"id":"%s","timeLimitSeconds":60,"readingTimeSeconds":0,"maxPoints":1,"design":{
				 "rows":[[{"id":"a1","blocks":[%s,{"id":"f","block":"field"}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["x"]}}]}}"""
				.formatted(UUID.randomUUID(), maps);

		var problem = json(add(quiz(), 1, body), 400);
		assertThat(problem.at("/errors/0/code").asString()).isEqualTo("too_many");
		assertThat(problem.at("/errors/0/params/max").asInt()).isEqualTo(500);
	}
}
