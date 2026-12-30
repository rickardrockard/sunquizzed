package sunquizzed.questiontype;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.error.Ids;

/** The administrator's way to every type, see {@code docs/contracts/admin.md}. */
@RestController
class AdminQuestionTypeController {

	private final HostTypes types;

	AdminQuestionTypeController(HostTypes types) {
		this.types = types;
	}

	@GetMapping("/api/admin/question-types")
	AdminTypeList list() {
		return new AdminTypeList(types.listForAdmin());
	}

	@PatchMapping("/api/admin/question-types/{id}")
	AdminType change(@PathVariable String id, @RequestBody TypeChange change) {
		return types.changeAnyones(Ids.parse(id), change);
	}

	record AdminTypeList(List<AdminType> questionTypes) {
	}
}
