package sunquizzed.quiz;

import java.beans.PropertyEditorSupport;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.WebDataBinder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.InitBinder;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.account.Accounts;

/**
 * The authoring API, see "Quizzes" in {@code docs/contracts/authoring.md}. Every request acts only on the
 * quizzes of who makes it: see {@link QuizService}.
 */
@RestController
@RequestMapping("/api/quizzes")
class QuizController {

	private final QuizService quizzes;

	private final Accounts accounts;

	QuizController(QuizService quizzes, Accounts accounts) {
		this.quizzes = quizzes;
		this.accounts = accounts;
	}

	/**
	 * Ids in paths are as strict as ids in bodies, and a bad one is {@code malformed_request}. It
	 * takes a property editor: when a converter refuses a value, Spring falls back to its own
	 * lenient editor.
	 */
	@InitBinder
	void strictIds(WebDataBinder binder) {
		binder.registerCustomEditor(UUID.class, new PropertyEditorSupport() {
			@Override
			public void setAsText(String text) {
				if (!RequestChecks.isId(text)) {
					throw new IllegalArgumentException("Not a 36-character UUID");
				}
				setValue(UUID.fromString(text));
			}
		});
	}

	@GetMapping
	QuizList list() {
		return new QuizList(quizzes.list(accounts.current()));
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	Quiz create(@RequestBody NewQuizRequest request) {
		return quizzes.create(request, accounts.current());
	}

	@GetMapping("/{quizId}")
	Quiz get(@PathVariable UUID quizId) {
		return quizzes.get(quizId, accounts.current());
	}

	@PatchMapping("/{quizId}")
	Quiz change(@PathVariable UUID quizId, @RequestParam int version, @RequestBody QuizChangeRequest request) {
		return quizzes.change(quizId, version, request, accounts.current());
	}

	@DeleteMapping("/{quizId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable UUID quizId, @RequestParam int version) {
		quizzes.delete(quizId, version, accounts.current());
	}

	@PostMapping("/{quizId}/questions")
	@ResponseStatus(HttpStatus.CREATED)
	Quiz addQuestion(@PathVariable UUID quizId, @RequestParam int version,
			@RequestParam(required = false) UUID before, @RequestBody QuestionRequest request) {
		return quizzes.addQuestion(quizId, version, before, request, accounts.current());
	}

	@PutMapping("/{quizId}/questions/{questionId}")
	Quiz replaceQuestion(@PathVariable UUID quizId, @PathVariable UUID questionId, @RequestParam int version,
			@RequestBody QuestionRequest request) {
		return quizzes.replaceQuestion(quizId, questionId, version, request, accounts.current());
	}

	@DeleteMapping("/{quizId}/questions/{questionId}")
	Quiz deleteQuestion(@PathVariable UUID quizId, @PathVariable UUID questionId, @RequestParam int version) {
		return quizzes.deleteQuestion(quizId, questionId, version, accounts.current());
	}

	@PutMapping("/{quizId}/question-order")
	Quiz reorder(@PathVariable UUID quizId, @RequestParam int version, @RequestBody QuestionOrderRequest request) {
		return quizzes.reorder(quizId, version, request, accounts.current());
	}

	record QuizList(List<QuizSummary> quizzes) {
	}
}
