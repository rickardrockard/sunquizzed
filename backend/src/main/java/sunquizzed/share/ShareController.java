package sunquizzed.share;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.account.Accounts;
import sunquizzed.account.Registration;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.Ids;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.quiz.Which;

/** What a host does with shares; every path needs a login. */
@RestController
@RequestMapping("/api/shares")
class ShareController {

	record NewShare(String quizId, String readyId, String language, Boolean smallIslands) {
	}

	record Change(Boolean open) {
	}

	/** @param publicUrl the address that players use, if the server is told one */
	record ShareList(@JsonInclude(JsonInclude.Include.NON_NULL) String publicUrl, List<ShareService.Listed> shares) {
	}

	private final ShareService service;
	private final Accounts accounts;

	private final Registration registration;

	ShareController(ShareService service, Accounts accounts, Registration registration) {
		this.registration = registration;
		this.service = service;
		this.accounts = accounts;
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	ShareService.Listed create(@RequestBody NewShare request) {
		Which which = Which.of(request.quizId(), request.readyId(), request.language(), request.smallIslands());
		return service.create(accounts.current(), which);
	}

	@GetMapping
	ShareList list() {
		return new ShareList(registration.publicUrl(), service.list(accounts.current()));
	}

	@PatchMapping("/{id}")
	ShareService.Listed change(@PathVariable String id, @RequestBody Change request) {
		if (request.open() == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/open")));
		}
		return service.open(accounts.current(), share(id), request.open());
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id) {
		service.delete(accounts.current(), share(id));
	}

	@DeleteMapping("/{id}/runs/{number}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void removeRun(@PathVariable String id, @PathVariable String number) {
		// No run has the number 0, so what is no number removes nothing.
		service.removeRun(accounts.current(), share(id), number.matches("[0-9]{1,9}") ? Integer.parseInt(number) : 0);
	}

	/** The id in a path: what is no id is no share. */
	static UUID share(String id) {
		try {
			return Ids.parse(id);
		}
		catch (ApiException notAnId) {
			throw new ApiException(ErrorCode.SHARE_NOT_FOUND);
		}
	}
}
