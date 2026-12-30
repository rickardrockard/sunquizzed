package sunquizzed.quiz;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The quizzes that come with the app, the same for every user. */
@RestController
@RequestMapping("/api/ready-quizzes")
class ReadyQuizController {

	private final ReadyQuizzes quizzes;

	ReadyQuizController(ReadyQuizzes quizzes) {
		this.quizzes = quizzes;
	}

	@GetMapping
	ReadyList list(@RequestParam(required = false) String language) {
		return new ReadyList(quizzes.list(language));
	}

	@GetMapping("/{id}")
	ReadyQuizzes.ReadyQuiz get(@PathVariable String id, @RequestParam(required = false) String language,
			@RequestParam(defaultValue = "true") boolean smallIslands) {
		return quizzes.get(id, language, smallIslands);
	}

	record ReadyList(List<ReadyQuizzes.Summary> quizzes) {
	}
}
