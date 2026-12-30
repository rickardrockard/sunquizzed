package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static sunquizzed.account.Quizzes.create;
import static sunquizzed.account.Quizzes.json;
import static sunquizzed.account.Quizzes.question;
import static sunquizzed.account.Quizzes.rename;
import static sunquizzed.account.Quizzes.startGame;
import static sunquizzed.account.Quizzes.titles;
import static sunquizzed.error.ProblemAssertions.assertProblem;

import java.net.http.HttpResponse;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.function.BiFunction;
import java.util.function.Function;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

/** A user has their own quizzes and no others. */
class OwnershipTest extends AccountTest {

	/** Every request that takes a quiz, at this version of it and about this question. */
	private record About(Quizzes.Made quiz, int version) {

		String path(String rest) {
			return "/api/quizzes/" + quiz.id() + rest;
		}
	}

	private static final String NO_QUESTION = "00000000-0000-0000-0000-000000000000";

	private static final List<BiFunction<Browser, About, HttpResponse<String>>> TAKE_A_QUIZ = List.of(
			(browser, about) -> browser.get(about.path("")),
			(browser, about) -> rename(browser, about.quiz().id(), about.version(), "Mine now"),
			// A title that is refused.
			(browser, about) -> rename(browser, about.quiz().id(), about.version(), ""),
			(browser, about) -> browser.change("DELETE", about.path("?version=" + about.version()), null),
			(browser, about) -> browser.change("POST", about.path("/questions?version=" + about.version()),
					question(UUID.randomUUID().toString())),
			(browser, about) -> browser.change("PUT",
					about.path("/questions/" + about.quiz().questionId() + "?version=" + about.version()),
					question(about.quiz().questionId())),
			(browser, about) -> browser.change("DELETE",
					about.path("/questions/" + about.quiz().questionId() + "?version=" + about.version()), null),
			(browser, about) -> browser.change("PUT", about.path("/question-order?version=" + about.version()),
					"{\"questionIds\":[\"%s\"]}".formatted(about.quiz().questionId())),
			// A question that the quiz does not have, which its owner would be told.
			(browser, about) -> browser.change("PUT", about.path("/questions/" + NO_QUESTION + "?version=" + about.version()),
					question(NO_QUESTION)),
			(browser, about) -> browser.change("DELETE",
					about.path("/questions/" + NO_QUESTION + "?version=" + about.version()), null),
			(browser, about) -> browser.change("PUT", about.path("/question-order?version=" + about.version()),
					"{\"questionIds\":[\"%s\"]}".formatted(NO_QUESTION)),
			(browser, about) -> startGame(browser, about.quiz().id()));

	@Test
	void anAccountHasOnlySoManyQuizzes() {
		var anna = browser();
		anna.logIn("anna");
		var bo = browser();
		bo.logIn("bo");
		var first = create(anna, "First");
		// All but three of the 200, without a request for each.
		copies("First", 196);

		List<HttpResponse<String>> answers;
		try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
			var sent = IntStream.range(0, 10)
					.mapToObj(i -> CompletableFuture.supplyAsync(
							() -> anna.change("POST", "/api/quizzes", "{\"title\":\"More\"}"), threads))
					.toList();
			answers = sent.stream().map(CompletableFuture::join).toList();
		}

		assertThat(answers).filteredOn(answer -> answer.statusCode() == 201).hasSize(3);
		assertThat(answers).filteredOn(answer -> answer.statusCode() != 201)
				.hasSize(7)
				.allSatisfy(answer -> assertProblem(answer, 409, "Conflict", "too_many_quizzes"));
		create(bo, "Bo's");

		// One who has more keeps them all, and can go on with them.
		copies("First", 5);
		assertThat(titles(anna)).hasSize(205);
		assertThat(rename(anna, first.id(), 2, "Renamed").statusCode()).isEqualTo(200);
	}

	private void copies(String title, int count) {
		jdbc.sql("""
				INSERT INTO quiz (id, title, timing, version, updated_at, owner_id)
				SELECT gen_random_uuid(), 'Copy', timing, 1, updated_at, owner_id
				FROM quiz, generate_series(1, ?) WHERE title = ?""")
				.params(count, title)
				.update();
	}

	@Test
	void anotherUsersQuizAnswersAsIfItDidNotExist() {
		var anna = browser();
		anna.logIn("anna");
		var bo = browser();
		bo.logIn("bo");
		var annas = create(anna, "Anna's");
		String before = anna.get("/api/quizzes/" + annas.id()).body();
		var none = new Quizzes.Made(UUID.randomUUID().toString(), UUID.randomUUID().toString());

		// With the version that the quiz has, and with another: neither may tell that it is there.
		for (int version : new int[] { 2, 1 }) {
			for (var request : TAKE_A_QUIZ) {
				var others = request.apply(bo, new About(annas, version));
				var missing = request.apply(bo, new About(none, version));

				assertThat(others.body()).isEqualTo(missing.body()).isNotEmpty();
				assertThat(others.statusCode()).isEqualTo(missing.statusCode()).isIn(400, 404);
			}
		}

		assertThat(anna.get("/api/quizzes/" + annas.id()).body()).isEqualTo(before);
		assertProblem(bo.get("/api/quizzes/" + annas.id()), 404, "Not Found", "quiz_not_found");
	}

	@Test
	void eachUserListsChangesPlaysAndDeletesTheirOwn() {
		var anna = browser();
		anna.logIn("anna");
		var bo = browser();
		bo.logIn("bo");
		var annas = create(anna, "Anna's");
		create(bo, "Bo's");

		assertThat(titles(anna)).containsExactly("Anna's");
		assertThat(titles(bo)).containsExactly("Bo's");
		assertThat(json(rename(anna, annas.id(), 2, "Renamed"), 200).path("title").asString()).isEqualTo("Renamed");
		assertProblem(rename(anna, annas.id(), 2, "Late"), 409, "Conflict", "quiz_changed");
		assertThat(startGame(anna, annas.id()).statusCode()).isEqualTo(201);
		assertThat(anna.change("DELETE", "/api/quizzes/" + annas.id() + "?version=3", null).statusCode())
				.isEqualTo(204);
		assertThat(titles(anna)).isEmpty();
		assertThat(titles(bo)).containsExactly("Bo's");
	}

	/** A question of another's quiz cannot be reached through one's own. */
	@Test
	void aQuestionIsReachedThroughItsOwnQuizOnly() {
		var anna = browser();
		anna.logIn("anna");
		var bo = browser();
		bo.logIn("bo");
		var annas = create(anna, "Anna's");
		var bos = create(bo, "Bo's");
		String before = anna.get("/api/quizzes/" + annas.id()).body();
		Function<String, String> path = rest -> "/api/quizzes/" + bos.id() + rest;

		assertProblem(bo.change("PUT", path.apply("/questions/" + annas.questionId() + "?version=2"),
				question(annas.questionId())), 404, "Not Found", "question_not_found");
		assertProblem(bo.change("DELETE", path.apply("/questions/" + annas.questionId() + "?version=2"), null), 404,
				"Not Found", "question_not_found");

		assertThat(anna.get("/api/quizzes/" + annas.id()).body()).isEqualTo(before);
	}
}
