package sunquizzed.info;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.map.MapFiles;

@RestController
class InfoController {

	private final InfoRepository repository;

	private final MapFiles map;

	private final String version;

	InfoController(InfoRepository repository, MapFiles map, @Value("${SUNQUIZZED_VERSION:dev}") String version) {
		this.repository = repository;
		this.map = map;
		this.version = version;
	}

	@GetMapping("/api/info")
	InfoResponse info() {
		return new InfoResponse(repository.welcomeMessage(), map.version(), version);
	}

	record InfoResponse(String message, String mapVersion, String version) {
	}
}
