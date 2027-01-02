package sunquizzed.share;

import static sunquizzed.share.ShareController.share;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.Ids;
import sunquizzed.error.ValidationFailedException;
import tools.jackson.databind.JsonNode;

/** Playing a share, for anyone with the link. */
@RestController
@RequestMapping("/api/shares/{id}")
class RunController {

	private static final String TOKEN = "Game-Token";

	record NewRun(String joinId, String nickname, Boolean asAccount) {
	}

	record Started(String token) {
	}

	record SentAnswer(Integer questionNumber, JsonNode answer) {
	}

	record Advance(String state, Integer questionNumber, Integer step, Integer page) {
	}

	private final RunService service;
	private final Accounts accounts;

	RunController(RunService service, Accounts accounts) {
		this.service = service;
		this.accounts = accounts;
	}

	@GetMapping("/board")
	RunService.Board board(@PathVariable String id, @RequestHeader(name = TOKEN, required = false) String token) {
		return service.board(share(id), token);
	}

	@PostMapping("/runs")
	@ResponseStatus(HttpStatus.CREATED)
	Started start(@PathVariable String id, @RequestBody NewRun request, HttpServletRequest client) {
		if (request.joinId() == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/joinId")));
		}
		UUID joinId = Ids.parse(request.joinId());
		UUID account = null;
		if (Boolean.TRUE.equals(request.asAccount())) {
			account = accounts.current();
			// Never a guest's run for one who believes to be logged in (ADR 0010).
			if (account == null) {
				throw new ApiException(ErrorCode.LOGIN_REQUIRED);
			}
		}
		return new Started(service.start(share(id), joinId, request.nickname(), client.getRemoteAddr(), account));
	}

	@GetMapping("/run")
	RunState state(@PathVariable String id, @RequestHeader(name = TOKEN, required = false) String token) {
		return service.state(share(id), token);
	}

	@PutMapping("/run/draft")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void draft(@PathVariable String id, @RequestHeader(name = TOKEN, required = false) String token,
			@RequestBody SentAnswer request) {
		check(request);
		service.draft(share(id), token, request.questionNumber(), request.answer());
	}

	@PostMapping("/run/answers")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void answer(@PathVariable String id, @RequestHeader(name = TOKEN, required = false) String token,
			@RequestBody SentAnswer request) {
		check(request);
		service.answer(share(id), token, request.questionNumber(), request.answer());
	}

	@PostMapping("/run/advance")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void advance(@PathVariable String id, @RequestHeader(name = TOKEN, required = false) String token,
			@RequestBody Advance request) {
		var errors = new java.util.ArrayList<FieldError>();
		if (request.state() == null) {
			errors.add(FieldError.required("/state"));
		}
		if (request.questionNumber() == null) {
			errors.add(FieldError.required("/questionNumber"));
		}
		ValidationFailedException.throwIfAny(errors);
		service.advance(share(id), token, request.state(), request.questionNumber(), request.step(),
				request.page());
	}

	private static void check(SentAnswer request) {
		var errors = new java.util.ArrayList<FieldError>();
		if (request.questionNumber() == null) {
			errors.add(FieldError.required("/questionNumber"));
		}
		if (request.answer() == null) {
			errors.add(FieldError.required("/answer"));
		}
		ValidationFailedException.throwIfAny(errors);
	}
}
