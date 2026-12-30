package sunquizzed.map;

import java.time.Duration;

import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/**
 * The map's files, for anyone. Their address holds {@link MapFiles#version()}, so they are kept for
 * ever: by the browser only, as a response may bring a cookie of its own. nginx compresses them.
 */
@RestController
class MapController {

	private static final CacheControl FOR_EVER = CacheControl.maxAge(Duration.ofDays(365)).cachePrivate().immutable();

	private final MapFiles files;

	MapController(MapFiles files) {
		this.files = files;
	}

	@GetMapping("/api/map/{version}/{name}")
	ResponseEntity<byte[]> file(@PathVariable String version, @PathVariable String name) {
		return send(version, name);
	}

	@GetMapping("/api/map/{version}/regions/{country}")
	ResponseEntity<byte[]> regions(@PathVariable String version, @PathVariable String country) {
		return send(version, "regions/" + country);
	}

	private ResponseEntity<byte[]> send(String version, String path) {
		byte[] content = files.version().equals(version) ? files.file(path) : null;
		if (content == null) {
			throw new ApiException(ErrorCode.NOT_FOUND);
		}
		return ResponseEntity.ok().cacheControl(FOR_EVER).contentType(MediaType.APPLICATION_JSON).body(content);
	}
}
