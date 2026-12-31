package sunquizzed.questiontype;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.account.Accounts;
import sunquizzed.error.Ids;

/** See "Question types" in {@code docs/contracts/authoring.md}. */
@RestController
class QuestionTypeController {

	private final HostTypes types;
	private final Accounts accounts;

	QuestionTypeController(HostTypes types, Accounts accounts) {
		this.types = types;
		this.accounts = accounts;
	}

	@GetMapping("/api/question-types")
	QuestionTypeList list() {
		return new QuestionTypeList(types.list(accounts.current()));
	}

	@PostMapping("/api/question-types")
	ResponseEntity<ListedType> make(@RequestBody NewType request) {
		HostTypes.Made made = types.make(request, accounts.current());
		return ResponseEntity.status(made.created() ? HttpStatus.CREATED : HttpStatus.OK).body(made.type());
	}

	@PatchMapping("/api/question-types/{id}")
	ListedType change(@PathVariable String id, @RequestBody TypeChange change) {
		return types.change(Ids.parse(id), change, accounts.current());
	}

	@DeleteMapping("/api/question-types/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id) {
		types.delete(Ids.parse(id), accounts.current());
	}

	record QuestionTypeList(List<ListedType> questionTypes) {
	}
}
