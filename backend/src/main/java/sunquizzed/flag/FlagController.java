package sunquizzed.flag;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** For the studio: which country each picture of a flag is of. Only for those who are logged in. */
@RestController
class FlagController {

	record Listed(List<Flags.Flag> flags) {
	}

	private final Flags flags;

	FlagController(Flags flags) {
		this.flags = flags;
	}

	@GetMapping("/api/flags")
	Listed flags() {
		return new Listed(flags.all());
	}
}
