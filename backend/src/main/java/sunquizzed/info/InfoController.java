package sunquizzed.info;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.map.MapFiles;

@RestController
class InfoController {

	private final InfoRepository repository;

	private final MapFiles map;

	InfoController(InfoRepository repository, MapFiles map) {
		this.repository = repository;
		this.map = map;
	}

	@GetMapping("/api/info")
	InfoResponse info() {
		return new InfoResponse(repository.welcomeMessage(), map.version());
	}

	record InfoResponse(String message, String mapVersion) {
	}
}
