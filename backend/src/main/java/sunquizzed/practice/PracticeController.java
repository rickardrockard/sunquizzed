package sunquizzed.practice;

import sunquizzed.quiz.Which;
import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.account.Accounts;
import tools.jackson.databind.JsonNode;

/** Every path needs a login. */
@RestController
@RequestMapping("/api/practice")
class PracticeController {

	record CheckRequest(String quizId, String readyId, String language, Boolean smallIslands, Integer version,
			Integer number, Integer step, JsonNode answer, JsonNode rulings, Boolean part) {
	}

	record Entry(Integer step, JsonNode answer, JsonNode rulings) {
	}

	record ResultsRequest(String quizId, String readyId, String language, Boolean smallIslands, Integer version,
			List<Entry> answers) {
	}

	record BestList(List<PracticeRepository.Listed> best) {
	}

	private final PracticeService service;
	private final Accounts accounts;

	PracticeController(PracticeService service, Accounts accounts) {
		this.service = service;
		this.accounts = accounts;
	}

	@GetMapping
	PracticeService.Quiz quiz(@RequestParam(required = false) String quizId,
			@RequestParam(required = false) String readyId, @RequestParam(required = false) String language,
			@RequestParam(required = false) Boolean smallIslands) {
		return service.quiz(Which.of(quizId, readyId, language, smallIslands), accounts.current());
	}

	@GetMapping("/question")
	PracticeService.Question question(@RequestParam(required = false) String quizId,
			@RequestParam(required = false) String readyId, @RequestParam(required = false) String language,
			@RequestParam(required = false) Boolean smallIslands,
			@RequestParam(required = false) Integer version, @RequestParam(required = false) Integer number,
			@RequestParam(required = false) Integer step) {
		return service.question(Which.of(quizId, readyId, language, smallIslands), accounts.current(), version,
				number, step);
	}

	@PostMapping("/check")
	PracticeService.Checked check(@RequestBody CheckRequest request) {
		return service.check(Which.of(request.quizId(), request.readyId(), request.language(), request.smallIslands()),
				accounts.current(), request.version(), request.number(), request.step(), request.answer(),
				request.rulings(), Boolean.TRUE.equals(request.part()));
	}

	@PostMapping("/results")
	PracticeService.Kept results(@RequestBody ResultsRequest request) {
		return service.results(
				Which.of(request.quizId(), request.readyId(), request.language(), request.smallIslands()),
				accounts.current(), request.version(), request.answers());
	}

	@GetMapping("/best")
	BestList best() {
		return new BestList(service.best(accounts.current()));
	}
}
