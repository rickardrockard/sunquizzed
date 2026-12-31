package sunquizzed.link;

import java.util.List;

import org.springframework.context.annotation.Conditional;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;

/** The administrator's switch, see {@code docs/contracts/links.md}. */
@RestController
@RequestMapping("/api/admin/metube")
@Conditional(MetubeSet.class)
class AdminMetubeController {

	private final FetchService fetches;

	AdminMetubeController(FetchService fetches) {
		this.fetches = fetches;
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Setting(boolean on, String version, boolean keepsFiles) {
	}

	record Change(Boolean on) {
	}

	@GetMapping
	Setting get() {
		var setting = fetches.setting();
		return new Setting(setting.on(), setting.version(), setting.keepsFiles());
	}

	@PutMapping
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void put(@RequestBody Change change) {
		if (change.on() == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/on")));
		}
		fetches.turn(change.on());
	}
}
