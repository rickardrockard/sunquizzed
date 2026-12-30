package sunquizzed.info;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class InfoController {

	private final InfoRepository repository;

	InfoController(InfoRepository repository) {
		this.repository = repository;
	}

	@GetMapping("/api/info")
	InfoResponse info() {
		return new InfoResponse(repository.welcomeMessage());
	}

	record InfoResponse(String message) {
	}
}
