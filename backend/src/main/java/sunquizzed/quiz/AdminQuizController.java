package sunquizzed.quiz;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.error.Ids;

/** The administrator's way to anyone's quiz, see {@code docs/contracts/admin.md}. */
@RestController
class AdminQuizController {

	private final QuizService quizzes;

	AdminQuizController(QuizService quizzes) {
		this.quizzes = quizzes;
	}

	@GetMapping("/api/admin/quizzes/{id}")
	Quiz get(@PathVariable String id) {
		return quizzes.getAnyones(Ids.parse(id));
	}

	@DeleteMapping("/api/admin/quizzes/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id) {
		quizzes.deleteAnyones(Ids.parse(id));
	}
}
